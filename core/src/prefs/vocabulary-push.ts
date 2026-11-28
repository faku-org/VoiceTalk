import type { VocabularyTerm } from './schema.ts'
import type { PrefsStore } from './store.ts'

// The user's own vocabulary lives in preferences; the voice sidecar applies it to what it hears (glossary,
// phonetic matching, hotwords). Pushed at startup (voice may still be booting) and whenever it changes.
// Never fatal: voice down = log and retry.

export interface VocabularyPusherOptions {
  port: number
  fetch?: typeof fetch
  delayMs?: (attempt: number) => number
  maxRetries?: number
  sleep?: (ms: number) => Promise<void>
  log?: (line: string) => void
}

export interface VocabularyPusher {
  /** Resolves true once the sidecar accepted the list, false on a rejection, giving up, or a newer push. */
  push(terms: readonly VocabularyTerm[]): Promise<boolean>
  watch(store: PrefsStore): () => void
}

const defaultDelay = (attempt: number): number =>
  Math.min(15_000, 1000 * 2 ** attempt)

export function createVocabularyPusher(
  opts: VocabularyPusherOptions,
): VocabularyPusher {
  const doFetch = opts.fetch ?? fetch
  const delay = opts.delayMs ?? defaultDelay
  const maxRetries = opts.maxRetries ?? 12
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const log = opts.log ?? (() => {})
  const url = `http://127.0.0.1:${opts.port}/glossary`
  let generation = 0

  async function push(terms: readonly VocabularyTerm[]): Promise<boolean> {
    const mine = ++generation
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (mine !== generation) return false
      try {
        const res = await doFetch(url, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ terms }),
        })
        if (res.ok) {
          log(`[stt] voice vocabulary set (${terms.length} terms)`)
          return true
        }
        if (res.status === 422) {
          log('[stt] voice rejected the vocabulary (422)')
          return false
        }
        log(`[stt] voice answered ${res.status} to the vocabulary`)
      } catch {
        // voice not reachable yet
      }
      if (attempt < maxRetries) await sleep(delay(attempt))
    }
    log('[stt] gave up pushing the vocabulary: voice unreachable')
    return false
  }

  const same = (a: readonly VocabularyTerm[], b: readonly VocabularyTerm[]) =>
    JSON.stringify(a) === JSON.stringify(b)

  return {
    push,
    watch(store) {
      void push(store.get().vocabulary)
      return store.subscribe((next, prev) => {
        if (!same(next.vocabulary, prev.vocabulary)) void push(next.vocabulary)
      })
    },
  }
}
