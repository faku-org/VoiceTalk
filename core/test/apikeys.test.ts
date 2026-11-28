import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCore } from '../src/app.ts'
import { createKeyStore, KeyError, setKeyStore } from '../src/apikeys/store.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vt-keys-'))
})
afterEach(() => {
  setKeyStore(null)
  rmSync(dir, { recursive: true, force: true })
})

const sourceOf = (store: ReturnType<typeof createKeyStore>, id: string) =>
  store.rows().find((r) => r.id === id)?.source

describe('key store', () => {
  test('a saved key is applied to the env and persisted', () => {
    const env: Record<string, string | undefined> = {}
    const store = createKeyStore(dir, env)
    expect(sourceOf(store, 'cartesia')).toBe('none')
    store.set('cartesia', '  ck-123  ')
    expect(env.CARTESIA_API_KEY).toBe('ck-123')
    expect(sourceOf(store, 'cartesia')).toBe('stored')
    const file = JSON.parse(readFileSync(join(dir, 'secrets.json'), 'utf8'))
    expect(file).toEqual({ CARTESIA_API_KEY: 'ck-123' })
    // A new process reads it back.
    const env2: Record<string, string | undefined> = {}
    createKeyStore(dir, env2)
    expect(env2.CARTESIA_API_KEY).toBe('ck-123')
  })

  test('a saved key wins over the system one; removing it restores the system one', () => {
    const env: Record<string, string | undefined> = { XAI_API_KEY: 'from-os' }
    const store = createKeyStore(dir, env)
    expect(sourceOf(store, 'xai')).toBe('system')
    store.set('xai', 'saved')
    expect(env.XAI_API_KEY).toBe('saved')
    store.set('xai', null)
    expect(env.XAI_API_KEY).toBe('from-os')
    expect(sourceOf(store, 'xai')).toBe('system')
  })

  test('removing the only copy deletes the variable', () => {
    const env: Record<string, string | undefined> = {}
    const store = createKeyStore(dir, env)
    store.set('openai', 'k')
    store.set('openai', '   ')
    expect(env.OPENAI_API_KEY).toBeUndefined()
  })

  test('rejects values with line breaks or absurd length', () => {
    const store = createKeyStore(dir, {})
    expect(() => store.set('openai', 'a\nb')).toThrow(KeyError)
    expect(() => store.set('openai', 'x'.repeat(600))).toThrow(KeyError)
  })

  test('imports known variables from a .env file and ignores the rest', () => {
    const env: Record<string, string | undefined> = {}
    const store = createKeyStore(dir, env)
    const file = join(dir, 'import.env')
    writeFileSync(
      file,
      [
        '# comment',
        'export ANTHROPIC_API_KEY="sk-ant-1"',
        "OPENAI_API_KEY='sk-oai-1'",
        'UNRELATED=1',
        'XAI_API_KEY=',
      ].join('\n'),
    )
    const result = store.import({ kind: 'file', path: file })
    expect(result.imported.sort()).toEqual(['anthropic', 'openai'])
    expect(result.found).toBe(2)
    expect(env.ANTHROPIC_API_KEY).toBe('sk-ant-1')
    expect(env.OPENAI_API_KEY).toBe('sk-oai-1')
    // Importing the same file again changes nothing.
    expect(store.import({ kind: 'file', path: file }).imported).toEqual([])
  })

  test('imports from the environment core started with', () => {
    const env: Record<string, string | undefined> = {
      CARTESIA_API_KEY: 'sys-c',
      OPENROUTER_API_KEY: 'sys-o',
    }
    const store = createKeyStore(dir, env)
    const result = store.import({ kind: 'env' })
    expect(result.imported.sort()).toEqual(['cartesia', 'openrouter'])
    // Now they are saved, so they survive the variable disappearing from the machine.
    const env2: Record<string, string | undefined> = {}
    const again = createKeyStore(dir, env2)
    expect(sourceOf(again, 'cartesia')).toBe('stored')
    expect(env2.OPENROUTER_API_KEY).toBe('sys-o')
  })

  test('a missing file is a KeyError, not a crash', () => {
    const store = createKeyStore(dir, {})
    expect(() =>
      store.import({ kind: 'file', path: join(dir, 'nope.env') }),
    ).toThrow(KeyError)
  })
})

describe('apiKeys over GraphQL', () => {
  const run = async (query: string) => {
    const { app } = createCore({ port: 4310, cartesiaApiKey: undefined })
    const res = await app.handle(
      new Request('http://localhost/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query }),
      }),
    )
    return (await res.json()) as {
      data?: Record<string, unknown>
      errors?: Array<{ message: string }>
    }
  }

  test('lists names and sources, never values', async () => {
    const env: Record<string, string | undefined> = {}
    setKeyStore(createKeyStore(dir, env))
    const set = await run(
      'mutation { setApiKey(id: anthropic, value: "sk-secret-value") { id source } }',
    )
    expect(set.errors).toBeUndefined()
    expect(JSON.stringify(set)).not.toContain('sk-secret-value')
    const list = await run('{ apiKeys { id env source restart } }')
    const rows = (list.data as { apiKeys: Array<Record<string, unknown>> })
      .apiKeys
    expect(rows.find((r) => r.id === 'anthropic')?.source).toBe('stored')
    expect(rows.find((r) => r.id === 'discord')?.restart).toBe(true)
    expect(JSON.stringify(list)).not.toContain('sk-secret-value')
  })

  test('a bad value is a GraphQL error', async () => {
    setKeyStore(createKeyStore(dir, {}))
    const res = await run(
      'mutation { importApiKeys(source: file, path: "") { found } }',
    )
    expect(res.errors?.[0]?.message).toContain('ruta')
  })
})
