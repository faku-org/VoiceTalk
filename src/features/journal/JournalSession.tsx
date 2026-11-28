import { useEffect, useState, type ReactNode } from 'react'
import {
  Check,
  NotebookPen,
  Pause,
  Play,
  SendHorizontal,
  Square,
} from 'lucide-react'
import { usePrefs } from '@/app/prefsContext'
import { fetchSession } from '@/features/sessions/api'
import { useLocalStore } from '@/lib/localStore'
import { bindingsStore, comboLabel } from '@/lib/shortcuts'
import type { CallLevels, CallView } from '@/features/call/use-call'
import type { ReviewLine } from './api'
import type { Remember } from './EditableLine'
import { addVocabulary } from './text'
import { TranscriptCard } from './TranscriptCard'
import { useLineEdits } from './useLineEdits'

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const ACTION =
  'inline-flex h-row-touch items-center justify-center gap-2 rounded-control px-5 text-body-lg font-medium'

/** The journal as the call screen shows it: lines the user said (the journal has no other speaker). */
function linesOf(view: CallView): ReviewLine[] {
  return view.transcript
    .filter((e) => e.speaker === 'user')
    .map((e) => ({
      id: e.id,
      text: e.text,
      marked: false,
      highlights: [],
      original: null,
    }))
}

/** Pausar / Reanudar and Terminar, side by side, right above the input bar. */
function Actions({
  paused,
  ready,
  onPause,
  onResume,
  onStop,
}: {
  paused: boolean
  ready: boolean
  onPause: () => void
  onResume: () => void
  onStop: () => void
}) {
  const bindings = useLocalStore(bindingsStore)
  const Icon = paused ? Play : Pause
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <button
        type="button"
        onClick={paused ? onResume : onPause}
        disabled={!ready}
        title={`${paused ? 'Reanudar' : 'Pausar'} (${comboLabel(bindings['call.pause'])})`}
        className={`${ACTION} border border-border bg-surface text-text hover:bg-surface-2 disabled:opacity-50 ${focusRing}`}
      >
        <Icon className="size-4" aria-hidden="true" />
        {paused ? 'Reanudar' : 'Pausar'}
      </button>
      <button
        type="button"
        onClick={onStop}
        title={`Terminar diario (${comboLabel(bindings['call.toggle'])})`}
        className={`${ACTION} bg-danger text-on-danger ${focusRing}`}
      >
        <Square className="size-4" aria-hidden="true" />
        Terminar diario
      </button>
    </div>
  )
}

/** The box to type a line. Enter saves, Shift+Enter breaks the line. */
function InputBar({
  onSend,
}: {
  /** Returns false when the line could not be sent (the socket is closed). */
  onSend: (text: string) => boolean
}) {
  const [draft, setDraft] = useState('')
  const empty = draft.trim() === ''
  const submit = () => {
    if (empty) return
    if (onSend(draft.trim())) setDraft('')
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="flex w-full items-end gap-2 rounded-3xl border border-border bg-surface p-2"
    >
      <label htmlFor="journal-input" className="sr-only">
        Escribe una línea para tu diario
      </label>
      <textarea
        id="journal-input"
        rows={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
        placeholder="Escribe una línea"
        className={`field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-text placeholder:text-muted ${focusRing}`}
      />
      <button
        type="submit"
        disabled={empty}
        aria-label="Guardar la línea"
        className={`grid size-10 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition-opacity duration-(--dur-fast) disabled:opacity-40 ${focusRing}`}
      >
        <SendHorizontal className="size-4" aria-hidden="true" />
      </button>
    </form>
  )
}

/** After the journal ends: its summary and topics (they take a moment), and how to review the lines. */
function Recap({
  sessionId,
  lines,
  onDone,
}: {
  sessionId: string | null
  lines: ReadonlyArray<ReviewLine>
  onDone: () => void
}) {
  const [summary, setSummary] = useState<{
    summary: string
    raised: string[]
  } | null>(null)
  const [waiting, setWaiting] = useState(true)

  useEffect(() => {
    if (!sessionId) return
    let live = true
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      tries++
      try {
        const detail = await fetchSession(sessionId)
        if (!live) return
        if (detail?.summary) {
          setSummary(detail.summary)
          setWaiting(false)
          return
        }
      } catch {
        // core busy: try again
      }
      if (!live) return
      if (tries >= 15) setWaiting(false)
      else timer = setTimeout(poll, 2500)
    }
    void poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sessionId])

  const marked = lines.filter((l) => l.marked || l.highlights.length > 0).length
  return (
    <section
      aria-labelledby="recap-title"
      className="w-full space-y-3 rounded-3xl border border-border bg-surface p-5"
    >
      <h3 id="recap-title" className="text-body-lg font-semibold">
        Revisión
      </h3>
      <p className="text-meta text-muted">
        Toca una palabra, o selecciona varias, para corregirlas o marcarlas. El
        marcador de la derecha marca la línea entera.
        {marked > 0 ? ` Marcadas: ${marked}.` : ''}
      </p>
      {summary ? (
        <div className="space-y-2">
          <p className="text-body-lg">{summary.summary}</p>
          {summary.raised.length > 0 && (
            <ul aria-label="Temas" className="flex flex-wrap gap-1.5">
              {summary.raised.map((topic) => (
                <li
                  key={topic}
                  className="rounded-full bg-surface-3 px-2.5 py-0.5 text-meta"
                >
                  {topic}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p role="status" className="text-meta text-muted">
          {waiting
            ? 'Preparando el resumen…'
            : 'El resumen no está listo; lo verás en Diarios.'}
        </p>
      )}
      <div className="flex justify-center pt-1">
        <button
          type="button"
          onClick={onDone}
          className={`${ACTION} bg-accent text-on-accent ${focusRing}`}
        >
          <Check className="size-4" aria-hidden="true" />
          Listo
        </button>
      </div>
    </section>
  )
}

/**
 * The journal screen: Ether in the middle, the page under her (the words you say, over the voice mound), then the
 * actions and the input bar. When it ends the same page stays for review.
 */
export function JournalSession({
  view,
  levels,
  open,
  paused,
  orb,
  word,
  clock,
  notices,
  onSend,
  onPause,
  onResume,
  onStop,
  onDone,
}: {
  view: CallView
  levels: CallLevels
  /** The session is live. False once it ended and the review is showing. */
  open: boolean
  paused: boolean
  orb: ReactNode
  /** Ether's state in words. */
  word: string
  clock: string | null
  notices: ReactNode
  onSend: (text: string) => boolean
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onDone: () => void
}) {
  const { prefs, update } = usePrefs()
  const edits = useLineEdits(view.sessionId)
  const lines = edits.merge(linesOf(view))
  const ready = view.phase === 'active'
  const listening = open && ready && !paused

  const correct = (
    line: ReviewLine,
    text: string,
    remember: Remember | null,
  ) => {
    void edits.correct(line, text)
    if (remember && prefs)
      void update({
        vocabulary: addVocabulary(
          prefs.vocabulary,
          remember.term,
          remember.heard,
        ),
      })
  }

  return (
    <section
      aria-labelledby="call-title"
      className="mx-auto mt-10 flex w-full max-w-3xl flex-col items-center gap-4"
    >
      <h2 id="call-title" className="sr-only">
        Diario
      </h2>
      <div className="flex flex-col items-center gap-2 text-center">
        {orb}
        <p
          role="status"
          className="flex items-center gap-2 text-body-lg font-medium"
        >
          <NotebookPen className="size-4 text-muted" aria-hidden="true" />
          {open ? word : 'Diario guardado'}
          {open && clock && (
            <span className="tabular-nums text-muted" aria-label="Duración">
              {clock}
            </span>
          )}
        </p>
        {notices}
      </div>

      <TranscriptCard
        lines={lines}
        levels={levels}
        listening={listening}
        editable={edits.canEdit}
        empty={
          open
            ? paused
              ? 'En pausa. Pulsa Reanudar para seguir.'
              : 'Habla cuando quieras. Lo que digas aparece aquí; nadie responde.'
            : 'No se dijo nada en este diario.'
        }
        partial={open && !paused ? view.partial : ''}
        onCorrect={correct}
        onMark={(line) => void edits.toggleMark(line)}
        onHighlight={(line, snippet, on) =>
          void edits.highlight(line, snippet, on)
        }
      />
      {edits.error && (
        <p role="alert" className="text-meta text-danger">
          {edits.error}
        </p>
      )}

      {open ? (
        <>
          <Actions
            paused={paused}
            ready={ready}
            onPause={onPause}
            onResume={onResume}
            onStop={onStop}
          />
          <InputBar onSend={onSend} />
        </>
      ) : (
        <Recap sessionId={view.sessionId} lines={lines} onDone={onDone} />
      )}
    </section>
  )
}
