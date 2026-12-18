import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  CircleDot,
  Headphones,
  History,
  MessagesSquare,
  NotebookPen,
  Phone,
  Settings,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  CaptureScreen,
  DetectPrompt,
  useCallDetection,
  useCapture,
} from '@/features/capture'
import type { CaptureApi } from '@/features/capture'
import { formatClock } from '@/features/capture/protocol'
import { DiscordScreen, useDiscordStatus } from '@/features/discord'
import type { DiscordStatusHandle } from '@/features/discord'
import { PreferencesScreen } from '@/features/preferences/PreferencesScreen'
import { SessionsScreen } from '@/features/sessions/SessionsScreen'
import { JournalsScreen } from '@/features/journal/JournalsScreen'
import { fadeVariants, transition } from '@/lib/motion'
import { useLocalStore } from '@/lib/localStore'
import { emitShortcut, type ShortcutId } from '@/lib/shortcuts'
import { useJournalStatus } from '@/features/call'
import { useElapsedSeconds } from '@/features/call/call-hooks'
import { CallSlot } from './callSlot'
import { usePrefs } from './prefsContext'
import { sidebarHiddenStore } from './sidebar'
import { TitleBar } from './TitleBar'
import { useGlobalShortcuts } from './useShortcuts'
import { useHermesGateway } from './useHermesGateway'

type View =
  | 'call'
  | 'capture'
  | 'discord'
  | 'sessions'
  | 'journals'
  | 'preferences'

const NAV: ReadonlyArray<{ id: View; label: string; icon: LucideIcon }> = [
  { id: 'call', label: 'Llamada', icon: Phone },
  { id: 'capture', label: 'Capturar', icon: Headphones },
  { id: 'discord', label: 'Discord', icon: MessagesSquare },
  { id: 'sessions', label: 'Sesiones', icon: History },
  { id: 'journals', label: 'Diarios', icon: NotebookPen },
  { id: 'preferences', label: 'Preferencias', icon: Settings },
]

function ViewBody({
  view,
  capture,
  discord,
}: {
  view: View
  capture: CaptureApi
  discord: DiscordStatusHandle
}) {
  switch (view) {
    case 'call':
      return <CallSlot />
    case 'capture':
      return <CaptureScreen capture={capture} />
    case 'discord':
      return <DiscordScreen handle={discord} />
    case 'sessions':
      return <SessionsScreen />
    case 'journals':
      return <JournalsScreen />
    case 'preferences':
      return <PreferencesScreen />
  }
}

/** Visible on every view while a call is being captured (privacy is visible, DESIGN.md). */
function RecordingBar({
  capture,
  onOpen,
}: {
  capture: CaptureApi
  onOpen: () => void
}) {
  const { active, levels } = capture
  if (!active) return null
  return (
    <div
      role="status"
      className="sticky top-titlebar z-20 flex flex-wrap items-center gap-x-3 gap-y-1 surface-recording px-4 py-2 text-body-lg sm:px-8"
    >
      <CircleDot className="size-4 shrink-0 text-danger" aria-hidden="true" />
      <span className="font-medium text-danger">Grabando llamada</span>
      <span className="text-muted">{active.name}</span>
      <span className="tabular-nums text-muted">
        {formatClock(levels.seconds)}
      </span>
      <button
        type="button"
        onClick={onOpen}
        className="ml-auto h-8 rounded-control px-3 text-body-lg font-medium text-accent hover:bg-accent/10"
      >
        Ver captura
      </button>
    </div>
  )
}

/** Same bar for an open journal session (ADR 0018): it stays pinned the whole time, paused or not. */
function JournalBar({ paused }: { paused: boolean }) {
  // Mounted only while the session is open, so the clock starts with it.
  const seconds = useElapsedSeconds(true)
  return (
    <div
      role="status"
      className="sticky top-titlebar z-20 flex flex-wrap items-center gap-x-3 gap-y-1 surface-recording px-4 py-2 text-body-lg sm:px-8"
    >
      <CircleDot className="size-4 shrink-0 text-danger" aria-hidden="true" />
      <span className="font-medium text-danger">Grabando diario</span>
      {paused && <span className="text-muted">En pausa</span>}
      <span className="tabular-nums text-muted">{formatClock(seconds)}</span>
    </div>
  )
}

export function AppShell() {
  const [view, setView] = useState<View>('call')
  const journal = useJournalStatus()
  const capture = useCapture()
  const detect = useCallDetection(capture)
  const { keyStatus, prefs } = usePrefs()
  useHermesGateway(prefs?.agent)
  // Without a bot token the feature is hidden entirely.
  const discordOn = keyStatus?.discord === true
  const discord = useDiscordStatus(discordOn)
  const recording = discord.status?.session ?? null
  const nav = NAV.filter(({ id }) => id !== 'discord' || discordOn)
  const reduced = useReducedMotion()
  const variants = fadeVariants(reduced)
  const sidebarHidden = useLocalStore(sidebarHiddenStore)
  const toggleSidebar = () => sidebarHiddenStore.set(!sidebarHiddenStore.get())

  useGlobalShortcuts((id: ShortcutId) => {
    switch (id) {
      case 'sidebar.toggle':
        toggleSidebar()
        return
      case 'nav.call':
        setView('call')
        return
      case 'nav.capture':
        setView('capture')
        return
      case 'nav.discord':
        if (discordOn) setView('discord')
        return
      case 'nav.sessions':
        setView('sessions')
        return
      case 'nav.journals':
        setView('journals')
        return
      case 'nav.preferences':
        setView('preferences')
        return
      case 'call.toggle':
      case 'call.pause':
        // The call screen owns these; from another view the first press only brings it up.
        if (view === 'call') emitShortcut(id)
        else setView('call')
        return
    }
  })

  return (
    <div className="min-h-dvh pt-titlebar">
      <TitleBar sidebarHidden={sidebarHidden} onToggleSidebar={toggleSidebar} />
      <div className="flex min-h-[calc(100dvh-var(--titlebar))]">
        <nav
          aria-label="Secciones"
          aria-hidden={sidebarHidden || undefined}
          inert={sidebarHidden}
          className={`sticky top-[calc(var(--titlebar)+0.75rem)] flex h-[calc(100dvh-var(--titlebar)-1.5rem)] shrink-0 flex-col gap-1 overflow-hidden transition-[width,padding,margin,border-color,box-shadow] duration-(--dur-layout) ease-standard ${
            sidebarHidden
              ? 'm-0 w-0 border border-transparent p-0'
              : 'm-3 w-14 rounded-2xl border border-border bg-surface p-2 shadow-sm md:w-56 md:p-3'
          }`}
        >
          <div className="my-auto flex flex-col gap-1">
            {nav.map(({ id, label, icon: Icon }) => {
              const active = view === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  aria-current={active ? 'page' : undefined}
                  title={label}
                  className={`flex h-10 items-center justify-center gap-3 rounded-control px-3 text-body-lg font-medium transition-colors duration-(--dur-fast) md:justify-start ${
                    active
                      ? 'bg-accent/10 text-accent'
                      : 'text-muted hover:bg-surface-2 hover:text-text'
                  }`}
                >
                  <Icon className="size-5 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">{label}</span>
                  {id === 'capture' && capture.active && (
                    <>
                      <CircleDot
                        className="ml-auto hidden size-4 text-danger md:block"
                        aria-hidden="true"
                      />
                      <span className="sr-only">grabando</span>
                    </>
                  )}
                  {id === 'discord' && recording && (
                    <CircleDot
                      className="size-3 shrink-0 text-danger md:ml-auto"
                      aria-label="Transcribiendo"
                    />
                  )}
                </button>
              )
            })}
          </div>
        </nav>

        <DetectPrompt
          detect={detect}
          onOpenPreferences={() => setView('preferences')}
        />

        <div className="min-w-0 flex-1">
          <RecordingBar capture={capture} onOpen={() => setView('capture')} />
          {journal && <JournalBar paused={journal.paused} />}
          <main className="px-4 py-8 sm:px-8">
            {recording && (
              <div
                role="status"
                className="mb-6 flex items-center gap-2 surface-recording rounded-control px-3 py-2 text-body text-danger"
              >
                <CircleDot className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  Transcribiendo {recording.channelName} en Discord (
                  {recording.guildName}).
                </span>
                {view !== 'discord' && (
                  <button
                    type="button"
                    onClick={() => setView('discord')}
                    className="shrink-0 font-medium underline"
                  >
                    Ver
                  </button>
                )}
              </div>
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={variants.initial}
                animate={variants.animate}
                exit={variants.exit}
                transition={transition}
              >
                <ViewBody view={view} capture={capture} discord={discord} />
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
    </div>
  )
}
