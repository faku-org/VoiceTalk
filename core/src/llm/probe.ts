// Try a brain with what is on screen before saving it: reach the endpoint, answer one short prompt, and (for the
// style comparison) answer it the way a call would, with the persona, the style and the user's own instructions.

import {
  createChatProvider,
  resolveBrainConfig,
  type LlmConfig,
} from './config.ts'
import { PERSONA_PROMPT } from './persona.ts'
import { PRESETS, type BrainPrefs } from './presets.ts'
import { stripThinkTags, type ChatProvider } from './provider.ts'

const PROBE_TOKENS = 200
const PROBE_TIMEOUT_MS = 30_000
const ERROR_CHARS = 240

export interface ProbeResult {
  ok: boolean
  /** Milliseconds until the answer was complete (or failed). */
  ms: number
  /** What it answered. Empty on failure. */
  text: string
  /** Spanish reason for the UI, without any key. Null on success. */
  error: string | null
  /** What was really tried: a provider that cannot run is not silently swapped for the local one. */
  provider: string
  model: string | null
}

export interface ProbeOptions {
  brain: BrainPrefs
  llmUrl: string
  prompt: string
  /** Answer as a call would: persona first. Off for a plain "does it answer" test. */
  persona?: boolean
  timeoutMs?: number
  env?: Record<string, string | undefined>
  /** Test seam. */
  make?: (cfg: LlmConfig) => ChatProvider
}

/** Never lets a key reach the UI, whatever the upstream put in its error. */
export function scrub(message: string, secret: string | undefined): string {
  let out = message
  if (secret) out = out.split(secret).join('…')
  out = out.replace(/(sk-|xai-|key-)[A-Za-z0-9_-]{8,}/g, '…')
  return out.length > ERROR_CHARS ? `${out.slice(0, ERROR_CHARS)}…` : out
}

export async function probeBrain(opts: ProbeOptions): Promise<ProbeResult> {
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  const cfg = resolveBrainConfig(
    opts.brain,
    opts.llmUrl,
    opts.env ?? process.env,
  )
  const base = { provider: opts.brain.provider, model: cfg.model ?? null }
  // The config degrades to the local brain when the chosen one cannot run: a test must say so, not hide it.
  if (cfg.provider !== opts.brain.provider) {
    const preset = PRESETS[opts.brain.provider]
    const missing =
      preset.keyRequired && preset.keyEnv
        ? `Falta la clave ${preset.keyEnv}.`
        : 'Falta la dirección del servidor.'
    return { ...base, ok: false, ms: elapsed(), text: '', error: missing }
  }

  const provider = (opts.make ?? createChatProvider)(cfg)
  const abort = new AbortController()
  const timer = setTimeout(
    () => abort.abort(),
    opts.timeoutMs ?? PROBE_TIMEOUT_MS,
  )
  try {
    let text = ''
    const messages = [
      ...(opts.persona !== false
        ? [{ role: 'system' as const, content: PERSONA_PROMPT }]
        : []),
      { role: 'user' as const, content: opts.prompt },
    ]
    const deltas = provider.stream(messages, {
      signal: abort.signal,
      maxTokens: PROBE_TOKENS,
    })
    for await (const d of stripThinkTags(deltas)) text += d
    if (abort.signal.aborted)
      return {
        ...base,
        ok: false,
        ms: elapsed(),
        text: '',
        error: 'No respondió a tiempo.',
      }
    text = text.trim()
    if (!text)
      return {
        ...base,
        ok: false,
        ms: elapsed(),
        text: '',
        error: 'Respondió vacío. Revisa el modelo.',
      }
    return { ...base, ok: true, ms: elapsed(), text, error: null }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      ...base,
      ok: false,
      ms: elapsed(),
      text: '',
      error: scrub(message, cfg.apiKey) || 'No se pudo conectar.',
    }
  } finally {
    clearTimeout(timer)
  }
}
