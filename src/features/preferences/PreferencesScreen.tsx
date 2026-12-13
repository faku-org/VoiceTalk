import { useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  Bot,
  Download,
  FolderOpen,
  Headphones,
  KeyRound,
  Keyboard,
  MapPin,
  Palette,
  Server,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import { GradientBlur } from '@/app/ui'
import { fadeVariants, transition } from '@/lib/motion'
import { AppearanceArea } from './areas/AppearanceArea'
import { AssistantArea } from './areas/AssistantArea'
import { CaptureArea } from './areas/CaptureArea'
import { DecisionsArea } from './areas/DecisionsArea'
import { FoldersArea } from './areas/FoldersArea'
import { KeysArea } from './areas/KeysArea'
import { LocationArea } from './areas/LocationArea'
import { ServicesArea } from './areas/ServicesArea'
import { ShortcutsArea } from './areas/ShortcutsArea'
import { UpdatesArea } from './areas/UpdatesArea'
import { PreferencesNavContext, type Area } from './nav'

interface AreaItem {
  id: Area
  label: string
  Icon: LucideIcon
}

// Grouped so the rail reads as a map instead of a flat list of ten.
const GROUPS: ReadonlyArray<{ title: string; items: ReadonlyArray<AreaItem> }> =
  [
    {
      title: 'Asistente',
      items: [
        { id: 'assistant', label: 'Asistente', Icon: Bot },
        { id: 'keys', label: 'Claves', Icon: KeyRound },
        { id: 'decisions', label: 'Decisiones', Icon: ShieldCheck },
      ],
    },
    {
      title: 'Este equipo',
      items: [
        { id: 'folders', label: 'Carpetas', Icon: FolderOpen },
        { id: 'location', label: 'Ubicación', Icon: MapPin },
        { id: 'capture', label: 'Captura', Icon: Headphones },
      ],
    },
    {
      title: 'Interfaz',
      items: [
        { id: 'appearance', label: 'Apariencia', Icon: Palette },
        { id: 'shortcuts', label: 'Atajos', Icon: Keyboard },
      ],
    },
    {
      title: 'Sistema',
      items: [
        { id: 'updates', label: 'Actualizaciones', Icon: Download },
        { id: 'services', label: 'Servicios', Icon: Server },
      ],
    },
  ]

function AreaBody({ area }: { area: Area }) {
  switch (area) {
    case 'assistant':
      return <AssistantArea />
    case 'keys':
      return <KeysArea />
    case 'decisions':
      return <DecisionsArea />
    case 'folders':
      return <FoldersArea />
    case 'location':
      return <LocationArea />
    case 'capture':
      return <CaptureArea />
    case 'appearance':
      return <AppearanceArea />
    case 'shortcuts':
      return <ShortcutsArea />
    case 'updates':
      return <UpdatesArea />
    case 'services':
      return <ServicesArea />
  }
}

export function PreferencesScreen() {
  const [area, setArea] = useState<Area>('assistant')
  const reduced = useReducedMotion()
  const variants = fadeVariants(reduced)
  const nav = useMemo(() => ({ go: setArea }), [])

  return (
    <PreferencesNavContext value={nav}>
      <div className="w-full space-y-4">
        <header>
          <h1 className="text-h1 font-semibold tracking-tight">Preferencias</h1>
        </header>

        <div className="flex flex-col gap-4 lg:flex-row lg:gap-10">
          {/* Narrow: a bar that sticks under the title bar and blurs what scrolls beneath it.
              Wide: a rail beside the content. */}
          <div className="sticky top-titlebar z-10 -mx-4 px-4 py-2 sm:-mx-8 sm:px-8 lg:top-[calc(var(--titlebar)+2rem)] lg:mx-0 lg:max-h-[calc(100dvh-var(--titlebar)-4rem)] lg:w-52 lg:shrink-0 lg:self-start lg:overflow-y-auto lg:p-1">
            <GradientBlur side="top" className="lg:hidden" />
            <nav
              aria-label="Áreas de preferencias"
              className="relative flex gap-1 overflow-x-auto lg:flex-col lg:gap-4 lg:overflow-visible"
            >
              {GROUPS.map((group) => (
                <div
                  key={group.title}
                  className="flex shrink-0 gap-1 lg:flex-col"
                >
                  <p className="hidden px-3 text-meta font-medium uppercase tracking-wide text-muted lg:block">
                    {group.title}
                  </p>
                  {group.items.map(({ id, label, Icon }) => {
                    const active = area === id
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setArea(id)}
                        aria-current={active ? 'page' : undefined}
                        className={`glass flex h-9 shrink-0 items-center gap-2.5 rounded-full border px-4 text-body-lg font-medium transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:rounded-control lg:px-3 ${
                          active
                            ? 'border-accent text-accent'
                            : 'border-border text-muted hover:bg-surface-2 hover:text-text'
                        }`}
                      >
                        <Icon
                          className="hidden size-4 shrink-0 lg:block"
                          aria-hidden="true"
                        />
                        {label}
                      </button>
                    )
                  })}
                </div>
              ))}
            </nav>
          </div>

          <div className="min-w-0 max-w-3xl flex-1">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={area}
                initial={variants.initial}
                animate={variants.animate}
                exit={variants.exit}
                transition={transition}
              >
                <AreaBody area={area} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </PreferencesNavContext>
  )
}
