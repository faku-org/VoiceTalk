import { TTS_CATALOG } from './catalog.ts'
import type { TtsOptions, TtsProvider } from './provider.ts'

// Local Caramel-2 TTS. The voice sidecar owns the model and streams pcm_s16le mono 24 kHz from POST /tts.
// See docs/adr/0024-caramel-local-tts.md.
export const CARAMEL_DEFAULT_VOICE_PORT = 8765
const ERROR_DETAIL_MAX = 200

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export interface CaramelLocalOptions {
  voiceId?: string
  /** Voice sidecar port. Defaults to VT_VOICE_PORT, else 8765. */
  port?: number
  url?: string
  fetchFn?: FetchLike
}

function defaultUrl(port?: number): string {
  const envPort = Number(process.env.VT_VOICE_PORT)
  const chosen =
    port ??
    (Number.isInteger(envPort) && envPort > 0
      ? envPort
      : CARAMEL_DEFAULT_VOICE_PORT)
  return `http://127.0.0.1:${chosen}/tts`
}

export class CaramelLocalTts implements TtsProvider {
  readonly name = 'caramel'
  private readonly voiceId: string
  private readonly url: string
  private readonly fetchFn: FetchLike
  private closed = false
  private readonly inflight = new Set<AbortController>()

  constructor(opts: CaramelLocalOptions = {}) {
    this.voiceId = opts.voiceId || TTS_CATALOG.caramel.defaultVoice
    this.url = opts.url ?? defaultUrl(opts.port)
    this.fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init))
  }

  // The sidecar loads the model on its own; nothing to open per utterance.
  warm(): void {}

  close(): void {
    this.closed = true
    for (const c of this.inflight) c.abort()
    this.inflight.clear()
  }

  stream(text: string, opts: TtsOptions = {}): AsyncIterable<Uint8Array> {
    return this.run(text, opts)
  }

  private async *run(
    text: string,
    opts: TtsOptions,
  ): AsyncGenerator<Uint8Array, void, void> {
    if (this.closed) throw new Error('caramel: provider closed')
    if (opts.signal?.aborted) return
    const ctrl = new AbortController()
    this.inflight.add(ctrl)
    const onAbort = (): void => ctrl.abort()
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    const stopped = (): boolean => ctrl.signal.aborted
    try {
      let res: Response
      try {
        res = await this.fetchFn(this.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            text,
            voice: opts.voiceId ?? this.voiceId,
          }),
          signal: ctrl.signal,
        })
      } catch (err) {
        if (stopped()) return
        throw new Error(`caramel: request failed (${errorName(err)})`)
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw new Error(
          `caramel: HTTP ${res.status}${detail ? ` ${detail.slice(0, ERROR_DETAIL_MAX)}` : ''}`,
        )
      }
      if (stopped()) return

      const reader = res.body?.getReader()
      if (!reader) throw new Error('caramel: empty response')
      // Aborting must unblock a pending read even when the transport ignores the signal.
      const cancelReader = (): void => {
        reader.cancel().catch(() => {})
      }
      ctrl.signal.addEventListener('abort', cancelReader, { once: true })
      if (stopped()) cancelReader()
      try {
        for (;;) {
          let next: Awaited<ReturnType<typeof reader.read>>
          try {
            next = await reader.read()
          } catch (err) {
            if (stopped()) return
            throw new Error(`caramel: stream failed (${errorName(err)})`)
          }
          if (next.done || stopped()) return
          if (next.value.length > 0) yield next.value
        }
      } finally {
        ctrl.signal.removeEventListener('abort', cancelReader)
        cancelReader()
      }
    } finally {
      opts.signal?.removeEventListener('abort', onAbort)
      this.inflight.delete(ctrl)
      ctrl.abort()
    }
  }
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : 'error'
}
