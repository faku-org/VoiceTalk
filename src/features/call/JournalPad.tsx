import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Mic, MicOff, SendHorizontal } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import type { TranscriptEntry } from './protocol'
import type { CallLevels } from './use-call'

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Steady glow under reduced motion: it says "listening" without moving. */
const STEADY_GLOW = 0.35

/** Maps a linear RMS (speech is ~0.02..0.3) to a glow 0..1. Eases in so quiet rooms stay dark. */
function glowFor(level: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, level - 0.01)) * 2.2)
}

/** The newest line, word by word so each one can flip in. The rest of the lines are plain text. */
function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/\s+/).map((word, i) => (
        <span
          key={`${i}-${word}`}
          className="word-flip"
          style={{ '--i': i } as CSSProperties}
        >
          {word}{' '}
        </span>
      ))}
    </>
  )
}

/**
 * The journal's dictation card: what was said, in order, a box to type a line, and the mic. The card's edge
 * glows with your voice. A typed line is saved as one more turn of yours and nobody answers it, so this does
 * not go through the chat service (which replies).
 */
export function JournalPad({
  entries,
  active,
  paused,
  levels,
  onSend,
  onTogglePause,
}: {
  entries: ReadonlyArray<TranscriptEntry>
  /** The session is open: lines can be typed. */
  active: boolean
  /** Listening is paused: the session stays open, nothing is transcribed. */
  paused: boolean
  levels: CallLevels
  /** Returns false when the line could not be sent (the socket is closed). */
  onSend: (text: string) => boolean
  onTogglePause: () => void
}) {
  const [draft, setDraft] = useState('')
  const end = useRef<HTMLLIElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const empty = draft.trim() === ''
  const listening = active && !paused

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [entries.length])

  // The glow is written straight to the element each frame: voice levels change ~50 times a second.
  useEffect(() => {
    const el = card.current
    if (!el) return
    if (!listening) {
      el.style.setProperty('--glow', '0')
      return
    }
    if (reduced) {
      el.style.setProperty('--glow', String(STEADY_GLOW))
      return
    }
    let frame = 0
    let smooth = 0
    const tick = () => {
      // Rise fast, fall slowly: it breathes with the voice instead of flickering.
      const target = glowFor(levels.mic())
      smooth += (target - smooth) * (target > smooth ? 0.35 : 0.08)
      el.style.setProperty('--glow', smooth.toFixed(3))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [listening, reduced, levels])

  const submit = () => {
    if (empty || !active) return
    if (onSend(draft.trim())) setDraft('')
  }

  const last = entries.length - 1

  return (
    <div
      ref={card}
      className="dictation-card flex min-h-64 flex-col rounded-3xl bg-surface-2 p-5 transition-[border-color] duration-(--dur-fast)"
    >
      <ol
        aria-label="Transcripción del diario"
        aria-live="polite"
        className="max-h-[45dvh] flex-1 space-y-2 overflow-y-auto text-body-lg leading-relaxed [perspective:600px]"
      >
        {entries.length === 0 && (
          <li className="text-muted">
            {active
              ? paused
                ? 'En pausa. Pulsa el micrófono para seguir.'
                : 'Habla cuando quieras. Lo que digas aparece aquí; nadie responde.'
              : 'Aquí aparece lo que dices durante el diario.'}
          </li>
        )}
        {entries.map((entry, i) => (
          <li key={entry.id}>
            {i === last ? <Words text={entry.text} /> : entry.text}
          </li>
        ))}
        <li ref={end} aria-hidden="true" />
      </ol>

      {active && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          className="mt-4 flex items-end gap-2"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor="journal-input" className="sr-only">
              Escribe una línea para tu diario
            </label>
            <textarea
              id="journal-input"
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter saves, Shift+Enter breaks the line. Composition (IME) keeps its own Enter.
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder="Escribe una línea"
              className={`field-sizing-content max-h-40 min-h-10 w-full resize-none rounded-2xl border border-border bg-surface px-3.5 py-2 text-text placeholder:text-muted ${focusRing}`}
            />
          </div>
          <button
            type="submit"
            disabled={empty}
            aria-label="Guardar la línea"
            className={`grid size-10 shrink-0 place-items-center rounded-full bg-surface-3 text-text transition-opacity duration-(--dur-fast) disabled:opacity-50 ${focusRing}`}
          >
            <SendHorizontal className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            aria-pressed={!paused}
            aria-label={paused ? 'Reanudar el dictado' : 'Pausar el dictado'}
            className={`grid size-12 shrink-0 place-items-center rounded-full transition-colors duration-(--dur-fast) ${
              paused
                ? 'bg-surface-3 text-muted hover:text-text'
                : 'bg-accent text-on-accent hover:brightness-110'
            } ${focusRing}`}
          >
            {paused ? (
              <MicOff className="size-5" aria-hidden="true" />
            ) : (
              <Mic className="size-5" aria-hidden="true" />
            )}
          </button>
        </form>
      )}
    </div>
  )
}
