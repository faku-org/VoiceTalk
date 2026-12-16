import { useEffect, useState } from 'react'
import { CircleAlert, Phone } from 'lucide-react'
import { usePrefs } from '@/app/prefsContext'
import type { CallMode } from '@/app/prefsTypes'
import { SessionStatus } from '@/app/ui'
import { formatClock } from '@/features/capture/protocol'
import { SHORTCUT_EVENT, shortcutBus, type ShortcutId } from '@/lib/shortcuts'
import { CallConversation } from '@/features/chat'
import { JournalSession } from '@/features/journal/JournalSession'
import { AgentTimeline } from './AgentTimeline'
import { useAfter, useElapsedSeconds, useMediaQuery } from './call-hooks'
import { CallControls, StartNote } from './CallControls'
import { EtherOrb } from './EtherOrb'
import { setJournalStatus } from './journalStatus'
import { Swap } from '@/app/Swap'
import { modeHint } from './modes'
import { ModePicker } from './ModePicker'
import {
  RESTING_AFTER_MS,
  etherStateFor,
  stateWord,
  type CallSnapshot,
} from './ether-state'
import { useCall, type CallView } from './use-call'

// Stage side in CSS px. Wide: Ether in the left column. Narrow: small and on top once the call is on.
// A journal puts her in the middle of the page, a little larger.
const STAGE_JOURNAL = 200
const STAGE_JOURNAL_NARROW = 150
const STAGE_WIDE = 240
const STAGE_ALONE_NARROW = 160
const STAGE_CALL_NARROW = 120

/** Notices under the orb: services missing, or the last error. */
function CallNotices({
  offlineNotice,
  agentOffline,
  error,
}: {
  offlineNotice: boolean
  agentOffline: boolean
  error: string | null
}) {
  return (
    <>
      {agentOffline && (
        <p role="status" className="max-w-sm text-meta text-muted">
          El agente no responde. La llamada sigue; no puedo hacer tareas en la
          PC por ahora.
        </p>
      )}
      {offlineNotice && (
        <p className="max-w-sm text-meta text-muted">
          Los servicios locales no están disponibles. Revisa su estado en
          Preferencias.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="flex max-w-sm items-start gap-2 text-left text-body text-danger"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </>
  )
}

/** The right-hand pane once a session exists: the journal pad or the call transcript. */
function ConversationPane({
  view,
  inCall,
  onApproval,
  onStopAgent,
}: {
  view: CallView
  inCall: boolean
  onApproval: (id: string, choice: 'once' | 'deny') => void
  onStopAgent: () => void
}) {
  return (
    <div className="w-full min-w-0 flex-1">
      <CallConversation inCall={inCall} live={view.transcript} />
      <AgentTimeline
        steps={view.steps}
        onApproval={onApproval}
        onStop={onStopAgent}
      />
      {view.latency && (
        <p className="mt-4 font-mono text-mono text-muted tabular-nums">
          Último turno: {Math.round(view.latency.latency.totalMs)} ms hasta el
          primer audio
        </p>
      )}
    </div>
  )
}

/** The mode picked on the start screen: the last one used until the user picks (prefs.callMode). */
function useChosenMode(): [CallMode, (next: CallMode) => void] {
  const { prefs, update } = usePrefs()
  const [picked, setPicked] = useState<CallMode | null>(null)
  const pick = (next: CallMode) => {
    setPicked(next)
    void update({ callMode: next })
  }
  return [picked ?? prefs?.callMode ?? 'call', pick]
}

export function CallScreen({
  corePort,
  offline = false,
}: {
  corePort: number | null
  /** Sidecar or model missing: Ether shows `offline` and says why. */
  offline?: boolean
}) {
  const { prefs } = usePrefs()
  const {
    view,
    levels,
    start,
    stop,
    pause,
    resume,
    sendText,
    answerApproval,
    stopAgent,
    dismiss,
  } = useCall(corePort, prefs?.capture.nativeMic ?? false)
  const [chosen, pick] = useChosenMode()
  const wide = useMediaQuery('(min-width: 1024px)')
  const inCall = view.phase !== 'idle'
  // After a call the transcript stays: keep the two-part layout instead of dropping it.
  const hasConversation =
    inCall || view.transcript.length > 0 || view.steps.length > 0
  // Once a session starts its mode is fixed: the picker is gone until it ends.
  const mode: CallMode = hasConversation ? view.mode : chosen
  const journal = mode === 'journal'
  const journalOpen = journal && inCall
  const paused = journalOpen && view.paused

  // The shell pins its recording bar on this (ADR 0018); cleared when the screen goes away.
  useEffect(() => {
    setJournalStatus(journalOpen ? { paused } : null)
  }, [journalOpen, paused])
  useEffect(() => () => setJournalStatus(null), [])

  // Shortcuts that belong to this screen (the shell routes them here, see AppShell).
  useEffect(() => {
    const onShortcut = (event: Event) => {
      const id = (event as CustomEvent<ShortcutId>).detail
      if (id === 'call.toggle') {
        if (inCall) stop()
        else if (corePort !== null) void start(chosen)
      } else if (id === 'call.pause' && journalOpen) {
        if (paused) resume()
        else pause()
      }
    }
    shortcutBus.addEventListener(SHORTCUT_EVENT, onShortcut)
    return () => shortcutBus.removeEventListener(SHORTCUT_EVENT, onShortcut)
  }, [
    inCall,
    corePort,
    chosen,
    journalOpen,
    paused,
    start,
    stop,
    pause,
    resume,
  ])

  const seconds = useElapsedSeconds(view.phase === 'active')
  const quiet = view.phase === 'idle' && !offline && view.error === null
  const longIdle = useAfter(quiet, RESTING_AFTER_MS)

  const snapshot: CallSnapshot = {
    phase: view.phase,
    agentState: view.agentState,
    agent: view.agent,
    error: view.error !== null,
    offline,
    longIdle,
  }
  // An open journal listens the whole time it is not paused, so she follows your voice instead of idling in the pauses.
  const attentive = journalOpen && view.phase === 'active' && !paused
  const orbState = attentive ? 'listening' : etherStateFor(snapshot)
  // A paused journal is not listening: say so instead of "En espera".
  const word =
    paused && view.phase === 'active'
      ? 'En pausa'
      : stateWord(orbState, view.phase)
  const stage =
    journal && hasConversation
      ? wide
        ? STAGE_JOURNAL
        : STAGE_JOURNAL_NARROW
      : wide
        ? STAGE_WIDE
        : hasConversation
          ? STAGE_CALL_NARROW
          : STAGE_ALONE_NARROW

  const notices = (
    <CallNotices
      offlineNotice={offline && !inCall}
      agentOffline={inCall && !journal && view.agent === 'offline'}
      error={view.error}
    />
  )

  // A journal has its own page: Ether centered, the transcript, the actions and the input bar (and, once it ends,
  // the review). The call keeps the two-column layout below.
  if (journal && hasConversation) {
    return (
      <JournalSession
        view={view}
        levels={levels}
        open={journalOpen}
        paused={paused}
        orb={
          <EtherOrb
            state={orbState}
            phase={view.phase}
            word={word}
            stage={stage}
            levels={levels}
          />
        }
        word={word}
        clock={view.phase === 'active' ? formatClock(seconds) : null}
        notices={notices}
        onSend={sendText}
        onPause={pause}
        onResume={resume}
        onStop={stop}
        onDone={dismiss}
      />
    )
  }

  return (
    <section aria-labelledby="call-title" className="mt-10">
      <h2 id="call-title" className="text-h2 font-semibold">
        {journal ? 'Diario' : 'Llamada'}
      </h2>

      {!inCall && (
        <div className="mt-4 flex flex-col items-center gap-2 text-center">
          <ModePicker value={chosen} onChange={pick} />
          <Swap id={chosen}>
            <p className="text-meta text-muted">{modeHint(chosen)}</p>
          </Swap>
        </div>
      )}

      <div
        className={`mt-6 flex flex-col gap-6 ${
          hasConversation
            ? 'items-center lg:flex-row lg:items-start lg:gap-8'
            : 'items-center py-6'
        }`}
      >
        <div
          className={`flex w-full flex-col items-center gap-4 text-center ${
            hasConversation ? 'lg:sticky lg:top-8 lg:w-70 lg:shrink-0' : ''
          }`}
        >
          <EtherOrb
            state={orbState}
            phase={view.phase}
            word={word}
            stage={stage}
            levels={levels}
          />
          <SessionStatus icon={Phone} word={word} />
          {view.phase === 'active' && (
            <p className="display tabular-nums" aria-label="Duración">
              {formatClock(seconds)}
            </p>
          )}
          {notices}
          <CallControls
            inCall={inCall}
            chosen={chosen}
            startDisabled={corePort === null}
            onStart={() => void start(chosen)}
            onStop={stop}
          />
          {!hasConversation && <StartNote mode={chosen} />}
        </div>

        {hasConversation && (
          <ConversationPane
            view={view}
            inCall={inCall}
            onApproval={answerApproval}
            onStopAgent={stopAgent}
          />
        )}
      </div>
    </section>
  )
}
