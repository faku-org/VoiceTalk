import { useRef, useState } from 'react'
import { Check, CircleAlert, ImagePlus, RotateCcw, Trash2 } from 'lucide-react'
import { Button, SectionTitle } from '@/app/ui'
import { ColorPicker } from '@/app/ColorPicker'
import { useLoadedPrefs } from '@/app/prefsContext'
import { useLocalStore } from '@/lib/localStore'
import {
  ACCENT_PRESETS,
  DEFAULT_CHOICE,
  MIN_TEXT_CONTRAST,
  accentContrast,
  accentStore,
  bgImageStore,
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

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <label
            htmlFor="accent-custom"
            className="block text-body-lg font-medium"
          >
            Color propio
          </label>
          <ColorPicker
            id="accent-custom"
            value={valid ? hex.toLowerCase() : '#1976d2'}
            onChange={(next) => {
              setHex(next)
              choose({ kind: 'custom', hex: next.toLowerCase() })
            }}
          />
        </div>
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
      </div>
      <p className="text-meta text-muted">
        Acepta HEX, rgb(), hsl() u oklch(). Se aplica al instante.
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

const MAX_BG_DATA_BYTES = 3_500_000

/** Reads an image file, downscales it to at most 1920 px and returns a compact data URL. */
async function imageToDataUrl(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'))
    reader.readAsDataURL(file)
  })
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return dataUrl
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const compact = canvas.toDataURL('image/jpeg', 0.84)
    return compact.length < dataUrl.length ? compact : dataUrl
  } catch {
    return dataUrl
  }
}

function BackgroundImagePicker() {
  const image = useLocalStore(bgImageStore)
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const choose = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    if (!file.type.startsWith('image/')) {
      setError('Elegí un archivo de imagen.')
      return
    }
    setBusy(true)
    try {
      const dataUrl = await imageToDataUrl(file)
      if (dataUrl.length > MAX_BG_DATA_BYTES) {
        setError('La imagen es demasiado grande. Probá con una más liviana.')
        return
      }
      bgImageStore.set(dataUrl)
    } catch {
      setError('No se pudo cargar la imagen.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="bg-image-title" className="space-y-3">
      <div>
        <h3 id="bg-image-title" className="text-h3 font-semibold">
          Imagen de fondo
        </h3>
        <p className="text-meta text-muted">
          Se usa detrás de toda la aplicación, con un velo del color de fondo
          para que el texto siga legible.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          id="bg-image-file"
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <Button
          variant="secondary"
          onClick={() => input.current?.click()}
          aria-busy={busy}
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          {image ? 'Cambiar imagen' : 'Elegir imagen'}
        </Button>
        {image && (
          <Button variant="ghost" onClick={() => bgImageStore.set('')}>
            <Trash2 className="size-4" aria-hidden="true" />
            Quitar imagen
          </Button>
        )}
      </div>
      {image && (
        <img
          src={image}
          alt="Vista previa del fondo"
          className="h-24 w-40 rounded-control border border-border object-cover"
        />
      )}
      {error && (
        <p aria-live="polite" className="text-meta text-danger">
          {error}
        </p>
      )}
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
      <BackgroundImagePicker />
      <p className="text-meta text-muted">
        El color de acento también tiñe el fondo de la ventana.
      </p>
    </div>
  )
}
