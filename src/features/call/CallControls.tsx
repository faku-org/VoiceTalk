import { Mic, NotebookPen, PhoneOff } from 'lucide-react'
import type { CallMode } from '@/app/prefsTypes'
import { useLocalStore } from '@/lib/localStore'
import { bindingsStore, comboLabel } from '@/lib/shortcuts'

const BUTTON =
  'inline-flex h-row-touch w-full max-w-xs items-center justify-center gap-2 rounded-control px-4 text-body-lg font-medium'

/**
 * Start button before a session, "Terminar" while a call is open. A journal's own actions (pause, end) sit above
 * its input bar, see `JournalSession`.
 */
export function CallControls({
  inCall,
  chosen,
  startDisabled,
  onStart,
  onStop,
}: {
  inCall: boolean
  /** Mode picked on the start screen. */
  chosen: CallMode
  startDisabled: boolean
  onStart: () => void
  onStop: () => void
}) {
  const bindings = useLocalStore(bindingsStore)
  const toggleHint = comboLabel(bindings['call.toggle'])
  if (!inCall) {
    const StartIcon = chosen === 'journal' ? NotebookPen : Mic
    return (
      <button
        type="button"
        onClick={onStart}
        disabled={startDisabled}
        title={`${chosen === 'journal' ? 'Empezar diario' : 'Iniciar llamada'} (${toggleHint})`}
        className={`${BUTTON} bg-accent text-on-accent disabled:opacity-50`}
      >
        <StartIcon className="size-4" aria-hidden="true" />
        {chosen === 'journal' ? 'Empezar diario' : 'Iniciar llamada'}
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onStop}
      title={`Terminar (${toggleHint})`}
      className={`${BUTTON} bg-danger text-on-danger`}
    >
      <PhoneOff className="size-4" aria-hidden="true" />
      Terminar
    </button>
  )
}

/** The privacy line of the start screen. */
export function StartNote({ mode }: { mode: CallMode }) {
  return (
    <p className="max-w-sm text-meta text-muted">
      {mode === 'journal'
        ? 'El audio se procesa en este equipo. Al terminar se guarda la sesión con su resumen.'
        : 'El audio se procesa en este equipo; la voz del asistente se genera en la nube.'}
    </p>
  )
}
