import { useEffect, useRef, useState } from 'react'
import { CircleAlert, RotateCcw } from 'lucide-react'
import { Button, SectionTitle } from '@/app/ui'
import { useLocalStore } from '@/lib/localStore'
import {
  SHORTCUTS,
  bindingsStore,
  comboKeys,
  comboOf,
  comboProblem,
  conflictOf,
  defaultBindings,
  type ShortcutDef,
  type ShortcutGroup,
  type ShortcutId,
} from '@/lib/shortcuts'

const GROUPS: ShortcutGroup[] = ['Navegación', 'Ventana', 'Llamada']

function Keycaps({ combo }: { combo: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {comboKeys(combo).map((key, i) => (
        <kbd
          key={`${key}-${i}`}
          className="inline-grid h-7 min-w-7 place-items-center rounded-control border border-border bg-surface-2 px-1.5 font-sans text-meta font-medium text-text"
        >
          {key}
        </kbd>
      ))}
    </span>
  )
}

function ShortcutRow({
  def,
  combo,
  recording,
  onRecord,
  onCancel,
  onReset,
  onCapture,
}: {
  def: ShortcutDef
  combo: string
  recording: boolean
  onRecord: () => void
  onCancel: () => void
  onReset: () => void
  onCapture: (combo: string) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const isDefault = combo === def.default

  // Focus stays on the button while recording so its keydown gets the next key.
  useEffect(() => {
    if (recording) button.current?.focus()
  }, [recording])

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="min-w-0 flex-1 text-body-lg">{def.label}</span>
      <button
        ref={button}
        type="button"
        onClick={recording ? onCancel : onRecord}
        onBlur={() => recording && onCancel()}
        onKeyDown={(e) => {
          if (!recording) return
          // Nothing else may react to the key being recorded (the window-level shortcuts included).
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Escape') {
            onCancel()
            return
          }
          const next = comboOf(e.nativeEvent)
          if (next) onCapture(next)
        }}
        aria-label={`Cambiar el atajo de ${def.label}`}
        className={`grid min-h-9 min-w-36 place-items-center rounded-control border px-3 py-1 transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          recording
            ? 'border-accent bg-accent/10 text-accent'
            : 'border-border bg-surface hover:bg-surface-2'
        }`}
      >
        {recording ? (
          <span className="text-meta font-medium">Pulsa las teclas…</span>
        ) : (
          <Keycaps combo={combo} />
        )}
      </button>
      <Button
        variant="ghost"
        className="h-8 px-2"
        onClick={onReset}
        disabled={isDefault}
        aria-label={`Restablecer el atajo de ${def.label}`}
        title="Restablecer"
      >
        <RotateCcw className="size-4" aria-hidden="true" />
      </Button>
    </li>
  )
}

/** Shortcuts apply at once and live in this installation (webview storage); core never needs them. */
export function ShortcutsArea() {
  const bindings = useLocalStore(bindingsStore)
  const [recording, setRecording] = useState<ShortcutId | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const capture = (id: ShortcutId, combo: string) => {
    const refused = comboProblem(combo)
    if (refused) {
      setProblem(refused)
      return
    }
    const clash = conflictOf(bindings, id, combo)
    if (clash) {
      const other = SHORTCUTS.find((s) => s.id === clash)
      setProblem(`Ya lo usa «${other?.label ?? clash}».`)
      return
    }
    setProblem(null)
    setRecording(null)
    bindingsStore.set({ ...bindings, [id]: combo })
  }

  return (
    <div className="w-full space-y-6">
      <SectionTitle
        title="Atajos"
        description="Elige una fila y pulsa la combinación nueva. Esc cancela. Los cambios se aplican al instante."
      />

      <p aria-live="polite" className="min-h-5 text-body-lg">
        {problem && (
          <span className="inline-flex items-center gap-1.5 text-danger">
            <CircleAlert className="size-4" aria-hidden="true" />
            {problem}
          </span>
        )}
      </p>

      <div className="grid gap-6 xl:grid-cols-2">
        {GROUPS.map((group) => (
          <section key={group} aria-labelledby={`shortcuts-${group}`}>
            <h3
              id={`shortcuts-${group}`}
              className="label-inset mb-2 text-h3 font-semibold"
            >
              {group}
            </h3>
            <ul className="divide-y divide-border rounded-card border border-border bg-surface">
              {SHORTCUTS.filter((s) => s.group === group).map((def) => (
                <ShortcutRow
                  key={def.id}
                  def={def}
                  combo={bindings[def.id]}
                  recording={recording === def.id}
                  onRecord={() => {
                    setProblem(null)
                    setRecording(def.id)
                  }}
                  onCancel={() => {
                    setRecording(null)
                    setProblem(null)
                  }}
                  onReset={() => {
                    const clash = conflictOf(bindings, def.id, def.default)
                    if (clash) {
                      const other = SHORTCUTS.find((s) => s.id === clash)
                      setProblem(
                        `El atajo original ya lo usa «${other?.label ?? clash}». Cámbialo primero.`,
                      )
                      return
                    }
                    setProblem(null)
                    bindingsStore.set({ ...bindings, [def.id]: def.default })
                  }}
                  onCapture={(combo) => capture(def.id, combo)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <Button
        onClick={() => {
          setProblem(null)
          setRecording(null)
          bindingsStore.set(defaultBindings())
        }}
      >
        <RotateCcw className="size-4" aria-hidden="true" />
        Restablecer todos
      </Button>
    </div>
  )
}
