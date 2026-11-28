import { useState } from 'react'
import { Check, CircleAlert, RotateCcw } from 'lucide-react'
import { Button, SectionTitle, inputClass } from '@/app/ui'
import { useLoadedPrefs } from '@/app/prefsContext'
import { useLocalStore } from '@/lib/localStore'
import {
  ACCENT_PRESETS,
  DEFAULT_CHOICE,
  MIN_TEXT_CONTRAST,
  accentContrast,
  accentStore,
  isHex,
  resolveAccent,
  type AccentChoice,
} from '@/lib/accent'
import type { ThemePreference } from '@/lib/theme'
import { ThemePicker } from '../ThemePicker'

function AccentPicker() {
  const choice = useLocalStore(accentStore)
  const initialHex = choice.kind === 'custom' ? choice.hex : '#1976d2'
  const [hex, setHex] = useState(initialHex)
  const customActive = choice.kind === 'custom'
  const valid = isHex(hex)

  const resolved = resolveAccent(choice)
  const ratios = resolved ? accentContrast(resolved) : null
  const low =
    ratios !== null &&
    (ratios.light < MIN_TEXT_CONTRAST || ratios.dark < MIN_TEXT_CONTRAST)

  const choose = (next: AccentChoice) => accentStore.set(next)

  return (
    <section aria-labelledby="accent-title" className="space-y-3">
      <div>
        <h3 id="accent-title" className="text-h3 font-semibold">
          Color de acento
        </h3>
        <p className="text-meta text-muted">
          Cambia botones, enlaces y foco. Se aplica al instante y vale para el
          tema claro y el oscuro.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Color de acento"
        className="flex flex-wrap gap-2"
      >
        {ACCENT_PRESETS.map((preset) => {
          const active =
            choice.kind === 'preset' ? choice.id === preset.id : false
          return (
            <label
              key={preset.id}
              className={`flex h-10 cursor-pointer items-center gap-2.5 rounded-full border px-3 pr-4 text-body-lg font-medium transition-colors duration-(--dur-fast) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
                active
                  ? 'border-accent bg-accent/10'
                  : 'border-border bg-surface hover:bg-surface-2'
              }`}
            >
              <input
                type="radio"
                name="accent"
                value={preset.id}
                checked={active}
                onChange={() => choose({ kind: 'preset', id: preset.id })}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className="grid size-5 place-items-center rounded-full border border-border"
                style={{ backgroundColor: preset.light }}
              >
                {active && <Check className="size-3 text-white" />}
              </span>
              {preset.label}
            </label>
          )
        })}
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) choose({ kind: 'custom', hex: hex.toLowerCase() })
        }}
        noValidate
      >
        <div className="space-y-1.5">
          <label
            htmlFor="accent-hex"
            className="block text-body-lg font-medium"
          >
            Color propio
          </label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Elegir un color"
              value={valid ? hex.toLowerCase() : '#1976d2'}
              onChange={(e) => setHex(e.target.value)}
              className="size-10 shrink-0 cursor-pointer rounded-control border border-border bg-surface p-1"
            />
            <input
              id="accent-hex"
              value={hex}
              onChange={(e) => setHex(e.target.value)}
              placeholder="#1976d2"
              spellCheck={false}
              maxLength={7}
              aria-invalid={valid ? undefined : true}
              aria-describedby="accent-hex-hint"
              className={`${inputClass} w-32 font-mono`}
            />
          </div>
        </div>
        <Button type="submit" disabled={!valid}>
          {customActive ? 'Actualizar' : 'Usar este color'}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setHex('#1976d2')
            choose(DEFAULT_CHOICE)
          }}
          disabled={choice.kind === 'preset' && choice.id === 'azul'}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          Volver al azul
        </Button>
      </form>
      <p id="accent-hex-hint" className="text-meta text-muted">
        Formato #rrggbb.
        {!valid && hex !== '' && ' Ese valor no es un color válido.'}
      </p>

      <p aria-live="polite" className="min-h-5 text-body-lg">
        {low && (
          <span className="inline-flex items-start gap-1.5 text-danger">
            <CircleAlert
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            Este color tiene poco contraste con el fondo: el texto en color de
            acento puede costar leerlo. Prueba uno más intenso.
          </span>
        )}
      </p>
    </section>
  )
}

/** The theme applies immediately and is saved on change; no separate button. */
export function AppearanceArea() {
  const { prefs, update } = useLoadedPrefs()
  const [error, setError] = useState<string | null>(null)

  const choose = async (theme: ThemePreference) => {
    setError(null)
    const failure = await update({ theme })
    if (failure) setError(failure)
  }

  return (
    <div className="w-full space-y-8">
      <SectionTitle
        title="Apariencia"
        description="Claro, oscuro o el del sistema, y el color de acento."
      />
      <ThemePicker value={prefs.theme} onChange={(t) => void choose(t)} />
      <p aria-live="polite" className="text-body-lg text-danger">
        {error}
      </p>
      <AccentPicker />
    </div>
  )
}
