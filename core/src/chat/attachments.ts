// What the user attaches to a message: another conversation (`@`) or a file or folder (a `<path>` in the text, or
// the clip). Resolved here into plain text blocks for the model; the stored message keeps only what was typed.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export type Attachment =
  | { kind: 'session'; id: string }
  | { kind: 'path'; path: string }

export const MAX_ATTACHMENTS = 8
const FILE_CHARS = 12_000
const TOTAL_CHARS = 40_000
const SESSION_CHARS = 8_000
const DIR_ENTRIES = 80
const DIR_FILES = 6
// Extensions read as text. Anything else is only named, never dumped.
const TEXT =
  /\.(txt|md|mdx|json|jsonc|toml|ya?ml|csv|tsv|log|ini|ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|c|h|cpp|hpp|cs|rb|php|sh|ps1|sql|html?|css|scss|xml|svg|graphql|gql)$/i

export function parseAttachments(raw: unknown): Attachment[] | null {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.length > MAX_ATTACHMENTS) return null
  const out: Attachment[] = []
  for (const a of raw) {
    if (typeof a !== 'object' || a === null) return null
    const r = a as Record<string, unknown>
    if (r.kind === 'session' && typeof r.id === 'string' && r.id)
      out.push({ kind: 'session', id: r.id })
    else if (
      r.kind === 'path' &&
      typeof r.path === 'string' &&
      r.path.trim() &&
      r.path.length <= 1024
    )
      out.push({ kind: 'path', path: r.path.trim() })
    else return null
  }
  return out
}

const looksLikePath = (s: string): boolean =>
  /^([a-zA-Z]:[\\/]|\\\\|\/|~[\\/]|\.{1,2}[\\/])/.test(s)

/** Every `<path>` in the text that looks like a file system path. */
export function pathsIn(text: string): string[] {
  const found: string[] = []
  for (const m of text.matchAll(/<([^<>\r\n]{2,1024})>/g)) {
    const p = m[1]!.trim()
    if (looksLikePath(p) && !found.includes(p)) found.push(p)
  }
  return found.slice(0, MAX_ATTACHMENTS)
}

/** `~` is the home folder. */
export function expandPath(p: string, home = homedir()): string {
  return resolve(/^~[\\/]/.test(p) ? join(home, p.slice(2)) : p)
}

const clip = (s: string, n: number): string =>
  s.length <= n ? s : `${s.slice(0, n)}\n… (recortado)`

export interface AttachmentDeps {
  /** The conversation as text, or null when it no longer exists. */
  session(id: string): { title: string; text: string } | null
  home?: string
}

function readTextFile(path: string): string | null {
  try {
    const raw = readFileSync(path)
    // A NUL byte early on means a binary file.
    if (raw.subarray(0, 4096).includes(0)) return null
    return raw.subarray(0, FILE_CHARS * 4).toString('utf8')
  } catch {
    return null
  }
}

function describePath(input: string, home: string): string {
  const path = expandPath(input, home)
  if (!existsSync(path)) return `Adjunto «${input}»: no existe.`
  let stat
  try {
    stat = statSync(path)
  } catch {
    return `Adjunto «${input}»: no se puede leer.`
  }
  if (stat.isFile()) {
    if (!TEXT.test(path))
      return `Adjunto «${input}»: archivo de ${stat.size} bytes (no es texto; no se incluye su contenido).`
    const body = readTextFile(path)
    return body === null
      ? `Adjunto «${input}»: no se puede leer como texto.`
      : `Adjunto «${input}» (archivo):\n\`\`\`\n${clip(body, FILE_CHARS)}\n\`\`\``
  }
  if (stat.isDirectory()) {
    let entries: string[]
    try {
      entries = readdirSync(path, { withFileTypes: true })
        .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .sort()
    } catch {
      return `Adjunto «${input}»: no se puede leer la carpeta.`
    }
    const shown = entries.slice(0, DIR_ENTRIES)
    const more =
      entries.length > shown.length
        ? `\n… y ${entries.length - shown.length} más`
        : ''
    // The first few text files of the folder, so "this project" has something to read.
    const files: string[] = []
    for (const name of shown) {
      if (files.length >= DIR_FILES) break
      if (name.endsWith('/') || !TEXT.test(name)) continue
      const body = readTextFile(join(path, name))
      if (body) files.push(`${name}:\n\`\`\`\n${clip(body, 2000)}\n\`\`\``)
    }
    return [
      `Adjunto «${input}» (carpeta):\n${shown.join('\n')}${more}`,
      ...files,
    ].join('\n\n')
  }
  return `Adjunto «${input}»: no es un archivo ni una carpeta.`
}

/** Text blocks for the model, one per attachment, within a total budget. Duplicates are read once. */
export function resolveAttachments(
  attachments: Attachment[],
  text: string,
  deps: AttachmentDeps,
): string[] {
  const home = deps.home ?? homedir()
  const wanted: Attachment[] = [...attachments]
  for (const p of pathsIn(text))
    if (!wanted.some((a) => a.kind === 'path' && a.path === p))
      wanted.push({ kind: 'path', path: p })
  const seen = new Set<string>()
  const blocks: string[] = []
  let used = 0
  for (const a of wanted.slice(0, MAX_ATTACHMENTS)) {
    const key =
      a.kind === 'session' ? `s:${a.id}` : `p:${expandPath(a.path, home)}`
    if (seen.has(key)) continue
    seen.add(key)
    let block: string
    if (a.kind === 'session') {
      const s = deps.session(a.id)
      block = s
        ? `Conversación adjunta «${s.title}»:\n${clip(s.text, SESSION_CHARS)}`
        : 'Conversación adjunta: ya no existe.'
    } else {
      block = describePath(a.path, home)
    }
    if (used + block.length > TOTAL_CHARS) {
      blocks.push(
        '(Se omitieron más adjuntos: el límite de contexto se alcanzó.)',
      )
      break
    }
    used += block.length
    blocks.push(block)
  }
  return blocks
}
