import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCore } from '../src/app.ts'
import {
  DEFAULT_PREFERENCES,
  VOCABULARY_MAX,
  patchSchema,
  preferencesSchema,
} from '../src/prefs/schema.ts'
import { createPrefsStore, setPrefsStore } from '../src/prefs/store.ts'
import { createVocabularyPusher } from '../src/prefs/vocabulary-push.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vt-vocab-'))
})
afterEach(() => {
  setPrefsStore(null)
  rmSync(dir, { recursive: true, force: true })
})

const noSleep = async () => {}

describe('vocabulary preference', () => {
  test('defaults to empty, trims, dedupes misheard and caps the size', () => {
    expect(DEFAULT_PREFERENCES.vocabulary).toEqual([])
    const parsed = patchSchema.parse({
      vocabulary: [
        { term: ' Ether ', misheard: ['Heater', ' Heater ', 'eter'] },
      ],
    })
    expect(parsed.vocabulary).toEqual([
      { term: 'Ether', misheard: ['Heater', 'eter'] },
    ])
    const many = Array.from({ length: VOCABULARY_MAX + 1 }, (_, i) => ({
      term: `t${i}`,
      misheard: [],
    }))
    expect(
      preferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, vocabulary: many })
        .success,
    ).toBe(false)
    expect(
      patchSchema.safeParse({ vocabulary: [{ term: '', misheard: [] }] })
        .success,
    ).toBe(false)
  })

  test('persists and round-trips through GraphQL', async () => {
    setPrefsStore(createPrefsStore(dir))
    const { app } = createCore({ port: 4310, cartesiaApiKey: undefined })
    const res = await app.handle(
      new Request('http://127.0.0.1/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          query:
            'mutation($i: PreferencesInput!) { updatePreferences(input: $i) { vocabulary { term misheard } } }',
          variables: {
            i: { vocabulary: [{ term: 'Ether', misheard: ['Heater'] }] },
          },
        }),
      }),
    )
    const body = (await res.json()) as { data?: any; errors?: unknown }
    expect(body.errors).toBeUndefined()
    expect(body.data.updatePreferences.vocabulary).toEqual([
      { term: 'Ether', misheard: ['Heater'] },
    ])
    expect(createPrefsStore(dir).get().vocabulary).toEqual([
      { term: 'Ether', misheard: ['Heater'] },
    ])
  })
})

describe('vocabulary pusher', () => {
  test('pushes at start and only when the vocabulary changes', async () => {
    const store = createPrefsStore(dir)
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({
        url,
        method: String(init.method),
        body: JSON.parse(String(init.body)),
      })
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch
    const stop = createVocabularyPusher({
      port: 8765,
      fetch: fn,
      sleep: noSleep,
    }).watch(store)
    await Bun.sleep(0)
    expect(calls).toEqual([
      {
        url: 'http://127.0.0.1:8765/glossary',
        method: 'PUT',
        body: { terms: [] },
      },
    ])

    store.update({ theme: 'dark' }) // unrelated
    await Bun.sleep(0)
    expect(calls).toHaveLength(1)

    store.update({ vocabulary: [{ term: 'Ether', misheard: ['Heater'] }] })
    await Bun.sleep(0)
    expect(calls).toHaveLength(2)
    expect(calls[1]!.body).toEqual({
      terms: [{ term: 'Ether', misheard: ['Heater'] }],
    })

    stop()
    store.update({ vocabulary: [] })
    await Bun.sleep(0)
    expect(calls).toHaveLength(2)
  })

  test('retries while voice is down; 422 stops', async () => {
    let n = 0
    const flaky = (async () => {
      n++
      if (n < 3) throw new Error('down')
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch
    expect(
      await createVocabularyPusher({
        port: 1,
        fetch: flaky,
        sleep: noSleep,
      }).push([]),
    ).toBe(true)
    expect(n).toBe(3)

    let m = 0
    const rejected = (async () => {
      m++
      return new Response('{}', { status: 422 })
    }) as unknown as typeof fetch
    expect(
      await createVocabularyPusher({
        port: 1,
        fetch: rejected,
        sleep: noSleep,
      }).push([]),
    ).toBe(false)
    expect(m).toBe(1)
  })
})
