// Checks a key against its provider with the cheapest authenticated read (a model or voice list, "who am I").
// The key goes only in the request header to the provider's own host; it is never logged, never put in a URL and
// never part of the answer. Network trouble is `unreachable`, not `invalid`: a wrong verdict would make people
// delete good keys.

import type { KeyId } from './store.ts'

export type KeyVerdict = 'valid' | 'invalid' | 'unreachable' | 'unsupported'

export interface KeyCheck {
  verdict: KeyVerdict
  /** Spanish, for the UI. Never contains the key. */
  message: string
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>

interface Probe {
  url: string
  headers: (key: string) => Record<string, string>
}

const PROBES: Partial<Record<KeyId, Probe>> = {
  anthropic: {
    url: 'https://api.anthropic.com/v1/models?limit=1',
    headers: (k) => ({ 'x-api-key': k, 'anthropic-version': '2023-06-01' }),
  },
  openai: {
    url: 'https://api.openai.com/v1/models',
    headers: (k) => ({ authorization: `Bearer ${k}` }),
  },
  xai: {
    url: 'https://api.x.ai/v1/models',
    headers: (k) => ({ authorization: `Bearer ${k}` }),
  },
  opencode: {
    url: 'https://opencode.ai/zen/v1/models',
    headers: (k) => ({ authorization: `Bearer ${k}` }),
  },
  openrouter: {
    url: 'https://openrouter.ai/api/v1/auth/key',
    headers: (k) => ({ authorization: `Bearer ${k}` }),
  },
  cartesia: {
    url: 'https://api.cartesia.ai/voices?limit=1',
    headers: (k) => ({ 'x-api-key': k, 'cartesia-version': '2025-04-16' }),
  },
  discord: {
    url: 'https://discord.com/api/v10/users/@me',
    headers: (k) => ({ authorization: `Bot ${k}` }),
  },
}

const TIMEOUT_MS = 8000

export async function checkKey(
  id: KeyId,
  raw: string,
  fetchFn: FetchLike = fetch,
  timeoutMs: number = TIMEOUT_MS,
): Promise<KeyCheck> {
  const key = raw.trim()
  if (!key) return { verdict: 'invalid', message: 'La clave está vacía.' }
  if (/[\s\0]/.test(key))
    return {
      verdict: 'invalid',
      message: 'La clave no puede tener espacios ni saltos de línea.',
    }
  const probe = PROBES[id]
  if (!probe)
    return {
      verdict: 'unsupported',
      message: 'Esta clave no se puede comprobar: depende de tu servidor.',
    }

  try {
    const res = await fetchFn(probe.url, {
      method: 'GET',
      headers: probe.headers(key),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    })
    if (res.ok) return { verdict: 'valid', message: 'La clave es válida.' }
    // Drain the body: some runtimes keep the socket until it is read.
    void res.body?.cancel().catch(() => {})
    if (res.status === 401 || res.status === 403)
      return {
        verdict: 'invalid',
        message: 'El proveedor no reconoce esta clave.',
      }
    return {
      verdict: 'unreachable',
      message: `No se pudo comprobar: el proveedor respondió ${res.status}.`,
    }
  } catch {
    return {
      verdict: 'unreachable',
      message: 'No se pudo comprobar: sin conexión con el proveedor.',
    }
  }
}
