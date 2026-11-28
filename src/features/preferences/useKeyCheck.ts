import { useCallback, useEffect, useRef, useState } from 'react'
import { gql } from '@/app/coreClient'
import type { ApiKeyId } from '@/app/prefsTypes'

const VALIDATE = `mutation ($id: ApiKeyId!, $value: String) {
  validateApiKey(id: $id, value: $value) { verdict message }
}`

export type KeyVerdict = 'valid' | 'invalid' | 'unreachable' | 'unsupported'

export type KeyCheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'done'; verdict: KeyVerdict; message: string }

/** Wait after the last keystroke before asking the provider: pasting is one request, typing is none. */
export const KEY_CHECK_DELAY_MS = 700

async function ask(id: ApiKeyId, value: string | null): Promise<KeyCheckState> {
  try {
    const data = await gql<{
      validateApiKey: { verdict: KeyVerdict; message: string }
    }>(VALIDATE, { id, value })
    return { kind: 'done', ...data.validateApiKey }
  } catch {
    return {
      kind: 'done',
      verdict: 'unreachable',
      message: 'No se pudo comprobar: el núcleo no respondió.',
    }
  }
}

/**
 * Validates the key as it is typed (debounced, latest answer wins) and, on demand, the one already saved.
 * `state` is what the field shows: the typed key while there is one, the saved key's check otherwise.
 */
export function useKeyCheck(id: ApiKeyId, value: string) {
  // The answer carries the key it was asked for: an answer for an older value is never shown.
  const [typed, setTyped] = useState<{ for: string; state: KeyCheckState }>({
    for: '',
    state: { kind: 'idle' },
  })
  const [saved, setSaved] = useState<KeyCheckState>({ kind: 'idle' })
  const trimmed = value.trim()

  useEffect(() => {
    if (!trimmed) return
    let live = true
    const timer = setTimeout(() => {
      void ask(id, trimmed).then(
        (state) => live && setTyped({ for: trimmed, state }),
      )
    }, KEY_CHECK_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, trimmed])

  const ticket = useRef(0)
  const checkSaved = useCallback(async () => {
    const mine = ++ticket.current
    setSaved({ kind: 'checking' })
    const next = await ask(id, null)
    if (mine === ticket.current) setSaved(next)
  }, [id])

  const state: KeyCheckState = !trimmed
    ? saved
    : typed.for === trimmed
      ? typed.state
      : { kind: 'checking' }
  return { state, checkSaved }
}
