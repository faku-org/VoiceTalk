import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkKey } from '../src/apikeys/validate.ts'
import { listProfiles } from '../src/agent/profile.ts'

const SECRET = 'sk-test-SECRET-1234567890'

function mock(status: number | Error) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  const fn = async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> })
    if (status instanceof Error) throw status
    return new Response('{}', { status })
  }
  return { fn, calls }
}

describe('checkKey', () => {
  test('200 is valid and the key travels only in the provider header', async () => {
    const m = mock(200)
    const r = await checkKey('openai', SECRET, m.fn)
    expect(r.verdict).toBe('valid')
    expect(m.calls[0]!.url).toBe('https://api.openai.com/v1/models')
    expect(m.calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`)
    expect(m.calls[0]!.url).not.toContain(SECRET)
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })

  test('each provider uses its own header and host', async () => {
    const cases: Array<[Parameters<typeof checkKey>[0], string, string]> = [
      ['anthropic', 'api.anthropic.com', 'x-api-key'],
      ['xai', 'api.x.ai', 'authorization'],
      ['openrouter', 'openrouter.ai', 'authorization'],
      ['cartesia', 'api.cartesia.ai', 'x-api-key'],
      ['discord', 'discord.com', 'authorization'],
    ]
    for (const [id, host, header] of cases) {
      const m = mock(200)
      await checkKey(id, SECRET, m.fn)
      expect(new URL(m.calls[0]!.url).host).toBe(host)
      expect(m.calls[0]!.headers[header]).toContain(SECRET)
    }
  })

  test('401 and 403 are invalid', async () => {
    expect((await checkKey('xai', SECRET, mock(401).fn)).verdict).toBe(
      'invalid',
    )
    expect((await checkKey('xai', SECRET, mock(403).fn)).verdict).toBe(
      'invalid',
    )
  })

  test('5xx, 429 and network errors are unreachable, never invalid', async () => {
    for (const s of [500, 503, 429]) {
      const r = await checkKey('openai', SECRET, mock(s).fn)
      expect(r.verdict).toBe('unreachable')
    }
    const down = await checkKey(
      'openai',
      SECRET,
      mock(new Error(`connect ECONNREFUSED ${SECRET}`)).fn,
    )
    expect(down.verdict).toBe('unreachable')
    expect(JSON.stringify(down)).not.toContain(SECRET)
  })

  test('a custom server cannot be checked and nothing is sent', async () => {
    const m = mock(200)
    expect((await checkKey('custom', SECRET, m.fn)).verdict).toBe('unsupported')
    expect(m.calls).toHaveLength(0)
  })

  test('empty or malformed keys are rejected without a request', async () => {
    const m = mock(200)
    expect((await checkKey('openai', '   ', m.fn)).verdict).toBe('invalid')
    expect((await checkKey('openai', 'a b', m.fn)).verdict).toBe('invalid')
    expect((await checkKey('openai', 'a\nb', m.fn)).verdict).toBe('invalid')
    expect(m.calls).toHaveLength(0)
  })
})

describe('listProfiles', () => {
  test('lists profile folders, hides default, sorted', () => {
    const home = mkdtempSync(join(tmpdir(), 'vt-hermes-'))
    try {
      for (const n of ['voicetalk', 'Default', 'alpha', '.hidden'])
        mkdirSync(join(home, 'profiles', n), { recursive: true })
      writeFileSync(join(home, 'profiles', 'stray.txt'), '')
      const r = listProfiles({ HERMES_HOME: home })
      expect(r).toEqual({
        names: ['alpha', 'voicetalk'],
        available: true,
        reason: null,
      })
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  test('no Hermes folder reports unavailable', () => {
    const home = mkdtempSync(join(tmpdir(), 'vt-hermes-'))
    try {
      const r = listProfiles({ HERMES_HOME: join(home, 'nope') })
      expect(r.available).toBe(false)
      expect(r.names).toEqual([])
      expect(r.reason).toBeTruthy()
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
