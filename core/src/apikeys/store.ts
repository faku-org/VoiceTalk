import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { parseEnv } from '../agent/profile.ts'
import { resolveDataDir } from '../prefs/store.ts'

// Central key store (ADR 0019). Keys live in `secrets.json` in the app data dir, never in the preferences
// and never in a GraphQL response: the UI only sees which keys exist and where they come from.

/** Every key the app can use. `env` is the variable the rest of core already reads; `restart` = read once at startup. */
export const KEY_CATALOG = [
  { id: 'anthropic', env: 'ANTHROPIC_API_KEY', restart: false },
  { id: 'openai', env: 'OPENAI_API_KEY', restart: false },
  { id: 'xai', env: 'XAI_API_KEY', restart: false },
  { id: 'opencode', env: 'OPENCODE_API_KEY', restart: false },
  { id: 'custom', env: 'VT_CUSTOM_LLM_KEY', restart: false },
  { id: 'cartesia', env: 'CARTESIA_API_KEY', restart: false },
  // The Hermes gateway inherits its env when it starts.
  { id: 'openrouter', env: 'OPENROUTER_API_KEY', restart: true },
  // The bot logs in once at startup.
  { id: 'discord', env: 'DISCORD_BOT_TOKEN', restart: true },
] as const

export type KeyId = (typeof KEY_CATALOG)[number]['id']
export const KEY_IDS = KEY_CATALOG.map((k) => k.id) as unknown as readonly [
  KeyId,
  ...KeyId[],
]

/** `stored`: saved from the app. `system`: only in the environment core started with. */
export type KeySource = 'stored' | 'system' | 'none'

export interface KeyRow {
  id: KeyId
  env: string
  source: KeySource
  /** Changes reach the feature only after the app restarts. */
  restart: boolean
}

export type ImportFrom = { kind: 'env' } | { kind: 'file'; path: string }

export interface ImportResult {
  imported: KeyId[]
  /** Variables the source had that this app knows. 0 = nothing to import. */
  found: number
}

export class KeyError extends Error {}

type Env = Record<string, string | undefined>

const VALUE_MAX = 512
const FILE_MAX_BYTES = 256 * 1024

export interface KeyStore {
  readonly path: string
  rows(): KeyRow[]
  /** Empty or null removes the saved key (the system value, if any, applies again). */
  set(id: KeyId, value: string | null): void
  import(from: ImportFrom): ImportResult
}

function clean(raw: string): string {
  const value = raw.trim()
  if (value.length > VALUE_MAX)
    throw new KeyError('La clave es demasiado larga')
  if (/[\r\n\0]/.test(value))
    throw new KeyError('La clave no puede tener saltos de línea')
  return value
}

/**
 * Saved keys win over the system environment, which stays as the fallback. The environment is captured once,
 * before anything is applied, so "import from the system" always sees what the machine provides.
 */
export function createKeyStore(dir: string, env: Env = process.env): KeyStore {
  const path = join(dir, 'secrets.json')
  const system: Partial<Record<KeyId, string>> = {}
  for (const { id, env: name } of KEY_CATALOG) {
    const value = env[name]?.trim()
    if (value) system[id] = value
  }

  function read(): Partial<Record<KeyId, string>> {
    if (!existsSync(path)) return {}
    try {
      const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
      const out: Partial<Record<KeyId, string>> = {}
      if (typeof raw === 'object' && raw !== null) {
        for (const { id, env: name } of KEY_CATALOG) {
          const value = (raw as Record<string, unknown>)[name]
          if (typeof value === 'string' && value.trim()) out[id] = value.trim()
        }
      }
      return out
    } catch {
      return {}
    }
  }

  function write(next: Partial<Record<KeyId, string>>): void {
    mkdirSync(dirname(path), { recursive: true })
    const body: Record<string, string> = {}
    for (const { id, env: name } of KEY_CATALOG) {
      const value = next[id]
      if (value) body[name] = value
    }
    const tmp = `${path}.tmp`
    writeFileSync(tmp, `${JSON.stringify(body, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })
    renameSync(tmp, path)
    try {
      chmodSync(path, 0o600)
    } catch {
      // Windows ignores POSIX modes; the app data dir is already per-user.
    }
  }

  let stored = read()

  function apply(): void {
    for (const { id, env: name } of KEY_CATALOG) {
      const value = stored[id] ?? system[id]
      if (value) env[name] = value
      else delete env[name]
    }
  }
  apply()

  return {
    path,
    rows() {
      return KEY_CATALOG.map(({ id, env: name, restart }) => ({
        id,
        env: name,
        restart,
        source: stored[id] ? 'stored' : system[id] ? 'system' : 'none',
      }))
    },
    set(id, value) {
      const next = { ...stored }
      const cleaned = value === null ? '' : clean(value)
      if (cleaned) next[id] = cleaned
      else delete next[id]
      write(next)
      stored = next
      apply()
    },
    import(from) {
      const source: Record<string, string> = {}
      if (from.kind === 'env') {
        for (const { id, env: name } of KEY_CATALOG) {
          const value = system[id]
          if (value) source[name] = value
        }
      } else {
        let text: string
        try {
          if (statSync(from.path).size > FILE_MAX_BYTES)
            throw new KeyError(
              'El archivo es demasiado grande para ser un .env',
            )
          text = readFileSync(from.path, 'utf8')
        } catch (err) {
          if (err instanceof KeyError) throw err
          throw new KeyError('No se pudo leer el archivo')
        }
        for (const [k, v] of Object.entries(parseEnv(text)))
          source[k.replace(/^export\s+/, '')] = v
      }
      const next = { ...stored }
      const imported: KeyId[] = []
      let found = 0
      for (const { id, env: name } of KEY_CATALOG) {
        const value = source[name]?.trim()
        if (!value) continue
        found++
        let cleaned: string
        try {
          cleaned = clean(value)
        } catch {
          continue
        }
        if (next[id] === cleaned) continue
        next[id] = cleaned
        imported.push(id)
      }
      if (imported.length > 0) {
        write(next)
        stored = next
        apply()
      }
      return { imported, found }
    },
  }
}

let shared: KeyStore | null = null

/** Process-wide store. The first call applies the saved keys to `process.env`, so call it before anything reads a key. */
export function getKeyStore(): KeyStore {
  shared ??= createKeyStore(resolveDataDir())
  return shared
}

/** Test hook. */
export function setKeyStore(store: KeyStore | null): void {
  shared = store
}
