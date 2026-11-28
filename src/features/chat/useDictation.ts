import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { startMic, type MicHandle } from '@/audio'
import { parseStatus } from '@/lib/sidecar'

export type DictationState = 'idle' | 'starting' | 'listening'

interface Live {
  ws: WebSocket
  mic: MicHandle | null
  closing: boolean
}

/**
 * Dictation into a text box: the mic goes straight to the voice sidecar (`/stt`), and each finished phrase comes back
 * through `onText`. Nothing is stored and no call is opened. A second `toggle` stops it.
 */
export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>('idle')
  const [error, setError] = useState<string | null>(null)
  const live = useRef<Live | null>(null)
  const onTextRef = useRef(onText)
  useEffect(() => {
    onTextRef.current = onText
  })

  const stop = useCallback(() => {
    const current = live.current
    live.current = null
    setState('idle')
    if (!current) return
    current.closing = true
    current.mic?.stop()
    try {
      current.ws.close()
    } catch {
      // already closed
    }
  }, [])

  useEffect(() => stop, [stop])

  const start = useCallback(async () => {
    if (live.current) return
    setError(null)
    setState('starting')
    let port: number
    try {
      const status = parseStatus(await invoke<unknown>('sidecar_status'))
      if (!status || status.voice.state !== 'healthy')
        throw new Error('voice not ready')
      port = status.voice.port
    } catch {
      setState('idle')
      setError('El reconocimiento de voz todavía no está disponible.')
      return
    }
    const ws = new WebSocket(`ws://127.0.0.1:${port}/stt`)
    ws.binaryType = 'arraybuffer'
    const current: Live = { ws, mic: null, closing: false }
    live.current = current
    ws.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data !== 'string') return
      try {
        const event = JSON.parse(ev.data) as { type?: string; text?: unknown }
        if (event.type === 'final' && typeof event.text === 'string')
          onTextRef.current(event.text)
      } catch {
        // Not JSON: ignore.
      }
    }
    ws.onclose = () => {
      if (live.current === current) {
        live.current = null
        current.mic?.stop()
        setState('idle')
        if (!current.closing)
          setError('Se cortó la conexión con el reconocimiento de voz.')
      }
    }
    ws.onopen = () => {
      startMic((frame) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(frame)
      }).then(
        (mic) => {
          if (current.closing) mic.stop()
          else {
            current.mic = mic
            setState('listening')
          }
        },
        (err: unknown) => {
          const denied =
            err instanceof DOMException && err.name === 'NotAllowedError'
          stop()
          setError(
            denied
              ? 'Sin permiso para usar el micrófono.'
              : 'No se pudo abrir el micrófono.',
          )
        },
      )
    }
  }, [stop])

  const toggle = useCallback(() => {
    if (live.current) stop()
    else void start()
  }, [start, stop])

  return { state, error, toggle, stop }
}
