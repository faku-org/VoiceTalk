import { useEffect, useState } from 'react'
import {
  Copy,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Square,
  X,
} from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { bindingsStore, comboLabel } from '@/lib/shortcuts'
import { useLocalStore } from '@/lib/localStore'
import { inTauri } from './coreClient'
import { GradientBlur } from './ui'

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent'

const barButton = `grid h-(--titlebar) w-11 place-items-center text-muted transition-colors duration-(--dur-fast) hover:bg-surface-2 hover:text-text ${focusRing}`

/** Minimize, maximize and close for the frameless window. Hidden in a plain browser (web dev). */
function WindowControls() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    const win = getCurrentWindow()
    let alive = true
    const sync = () => {
      void win.isMaximized().then((value) => {
        if (alive) setMaximized(value)
      })
    }
    sync()
    const off = win.onResized(sync)
    return () => {
      alive = false
      void off.then((fn) => fn())
    }
  }, [])

  const win = getCurrentWindow()
  const MaxIcon = maximized ? Copy : Square
  return (
    <div className="flex">
      <button
        type="button"
        aria-label="Minimizar"
        title="Minimizar"
        onClick={() => void win.minimize()}
        className={barButton}
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={maximized ? 'Restaurar' : 'Maximizar'}
        title={maximized ? 'Restaurar' : 'Maximizar'}
        onClick={() => void win.toggleMaximize()}
        className={barButton}
      >
        <MaxIcon
          className={maximized ? 'size-3.5 -scale-x-100' : 'size-3.5'}
          aria-hidden="true"
        />
      </button>
      <button
        type="button"
        aria-label="Cerrar"
        title="Cerrar"
        onClick={() => void win.close()}
        className={`grid h-(--titlebar) w-11 place-items-center text-muted transition-colors duration-(--dur-fast) hover:bg-danger hover:text-on-danger ${focusRing}`}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/**
 * In-app title bar of the frameless window: sidebar toggle, drag region, window buttons. Fixed on top, so the
 * page scrolls under it and the gradient blur keeps its buttons readable.
 */
export function TitleBar({
  sidebarHidden,
  onToggleSidebar,
}: {
  sidebarHidden: boolean
  onToggleSidebar: () => void
}) {
  const bindings = useLocalStore(bindingsStore)
  const Icon = sidebarHidden ? PanelLeftOpen : PanelLeftClose
  const label = sidebarHidden
    ? 'Mostrar la barra lateral'
    : 'Ocultar la barra lateral'
  return (
    <header className="fixed inset-x-0 top-0 z-40 h-(--titlebar)">
      <GradientBlur side="top" />
      <div
        data-tauri-drag-region
        className="relative flex h-full items-center select-none"
      >
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={label}
          aria-pressed={sidebarHidden}
          title={`${label} (${comboLabel(bindings['sidebar.toggle'])})`}
          className={`${barButton} ml-1 w-10 rounded-control`}
        >
          <Icon className="size-5" aria-hidden="true" />
        </button>
        <span
          data-tauri-drag-region
          className="pointer-events-none ml-1 font-display text-body-lg font-semibold tracking-tight text-text"
        >
          VoiceTalk
        </span>
        <div data-tauri-drag-region className="h-full flex-1" />
        {inTauri() && <WindowControls />}
      </div>
    </header>
  )
}
