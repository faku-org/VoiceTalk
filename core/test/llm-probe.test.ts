import { describe, expect, test } from 'bun:test'
import { probeBrain, scrub } from '../src/llm/probe.ts'
import { DEFAULT_BRAIN, type BrainPrefs } from '../src/llm/presets.ts'
import type { ChatMessage, ChatProvider } from '../src/llm/provider.ts'

const brain = (over: Partial<BrainPrefs> = {}): BrainPrefs => ({
  ...DEFAULT_BRAIN,
  ...over,
})

function fake(
  deltas: string[],
  seen: ChatMessage[][] = [],
  fail?: Error,
): () => ChatProvider {
  return () => ({
    name: 'fake',
    async *stream(messages) {
      seen.push(messages)
      if (fail) throw fail
      for (const d of deltas) yield d
    },
  })
}

describe('probeBrain', () => {
  test('returns the answer and the time it took', async () => {
    const seen: ChatMessage[][] = []
    const r = await probeBrain({
      brain: brain(),
      llmUrl: 'http://127.0.0.1:8080',
      prompt: 'hola',
      make: fake(['Hola, ', 'soy Ether.'], seen),
      env: {},
    })
    expect(r.ok).toBe(true)
    expect(r.text).toBe('Hola, soy Ether.')
    expect(r.error).toBeNull()
    expect(r.ms).toBeGreaterThanOrEqual(0)
    // persona first, then the user's prompt
    expect(seen[0]![0]!.role).toBe('system')
    expect(seen[0]!.at(-1)).toEqual({ role: 'user', content: 'hola' })
  })

  test('strips reasoning tags like a call does', async () => {
    const r = await probeBrain({
      brain: brain(),
      llmUrl: '',
      prompt: 'x',
      make: fake(['<think>hmm</think>Listo']),
      env: {},
    })
    expect(r.text).toBe('Listo')
  })

  test('the style and the custom instructions reach the provider config', async () => {
    const got: { style?: string; systemPrompt?: string } = {}
    await probeBrain({
      brain: brain({ style: 'conciso', systemPrompt: 'Llámame Faku' }),
      llmUrl: '',
      prompt: 'x',
      env: {},
      make: (cfg) => {
        got.style = cfg.style
        got.systemPrompt = cfg.systemPrompt
        return fake(['ok'])()
      },
    })
    expect(got).toEqual({ style: 'conciso', systemPrompt: 'Llámame Faku' })
  })

  test('a provider that cannot run is reported, not swapped for the local one', async () => {
    const r = await probeBrain({
      brain: brain({ provider: 'claude' }),
      llmUrl: '',
      prompt: 'x',
      make: fake(['nunca']),
      env: {},
    })
    expect(r.ok).toBe(false)
    expect(r.provider).toBe('claude')
    expect(r.error).toContain('ANTHROPIC_API_KEY')
  })

  test('a custom endpoint without address says so', async () => {
    const r = await probeBrain({
      brain: brain({ provider: 'custom' }),
      llmUrl: '',
      prompt: 'x',
      make: fake(['nunca']),
      env: {},
    })
    expect(r.ok).toBe(false)
    expect(r.error).toContain('dirección')
  })

  test('an upstream failure comes back without the key', async () => {
    const r = await probeBrain({
      brain: brain({ provider: 'openai' }),
      llmUrl: '',
      prompt: 'x',
      env: { OPENAI_API_KEY: 'sk-secret123456789' },
      make: fake([], [], new Error('401 bad key sk-secret123456789')),
    })
    expect(r.ok).toBe(false)
    expect(r.error).not.toContain('sk-secret123456789')
    expect(r.error).toContain('401')
  })

  test('an empty answer is a failure', async () => {
    const r = await probeBrain({
      brain: brain(),
      llmUrl: '',
      prompt: 'x',
      make: fake(['  ']),
      env: {},
    })
    expect(r.ok).toBe(false)
    expect(r.error).toContain('vacío')
  })

  test('times out', async () => {
    const r = await probeBrain({
      brain: brain(),
      llmUrl: '',
      prompt: 'x',
      timeoutMs: 20,
      env: {},
      make: () => ({
        name: 'slow',
        async *stream(_m, opts) {
          await new Promise<void>((resolve) =>
            opts?.signal?.addEventListener('abort', () => resolve()),
          )
          yield ''
        },
      }),
    })
    expect(r.ok).toBe(false)
    expect(r.error).toContain('a tiempo')
  })
})

describe('scrub', () => {
  test('hides the key and anything key-shaped, and caps the length', () => {
    expect(scrub('bad abc123', 'abc123')).toBe('bad …')
    expect(scrub('token xai-ABCDEFGH12345 no', undefined)).toBe('token … no')
    expect(scrub('x'.repeat(500), undefined).length).toBeLessThan(260)
  })
})
