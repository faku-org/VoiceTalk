import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CircleAlert } from 'lucide-react'
import { DUR, EASE } from '@/lib/motion'
import { hsvToRgb, parseColor, rgbToHsv, toHex, type Hsv } from '@/lib/color'
import { Slider } from './Slider'
import { place, type Placement } from '@/lib/placement'

const HUE_RAIL =
  'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)'
const SURFACE_W = 232

/** Black or white text, whichever reads better on `hex`. */
function inkOn(hex: string): string {
  const c = parseColor(hex)
  if (!c) return '#000'
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const L = 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
  return L > 0.4 ? '#0a1220' : '#ffffff'
}

/**
 * Colour field: the swatch is the whole control (it shows the hex over the colour) and opens a popover with a
 * saturation / brightness area, a hue slider and a text field that takes HEX (3, 4, 6, 8 digits), `rgb()` /
 * `rgba()`, `hsl()` and `oklch()`. The value is always `#rrggbb`: transparency is dropped.
 */
export function ColorPicker({
  id,
  value,
  onChange,
  'aria-label': ariaLabel = 'Elegir un color',
  className = '',
}: {
  id?: string
  /** `#rrggbb`. */
  value: string
  onChange: (hex: string) => void
  'aria-label'?: string
  className?: string
}) {
  const reduced = useReducedMotion()
  const uid = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<Placement | null>(null)
  const parsed = parseColor(value)
  const safe = parsed ? toHex(parsed) : '#1976d2'
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(parseColor(safe)!))
  const [draft, setDraft] = useState(safe)
  const [bad, setBad] = useState(false)
  const [dropped, setDropped] = useState(false)

  // The value can change from outside (reset, presets): follow it unless it is what this picker just emitted.
  useEffect(() => {
    if (toHex(hsvToRgb(hsv)) === safe) return
    setHsv(rgbToHsv(parseColor(safe)!))
    setDraft(safe)
    setBad(false)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only the external value drives this
  }, [safe])

  const emit = (next: Hsv) => {
    setHsv(next)
    const hex = toHex(hsvToRgb(next))
    setDraft(hex)
    setBad(false)
    setDropped(false)
    if (hex !== safe) onChange(hex)
  }

  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const t = triggerRef.current
      if (!t) return
      const r = t.getBoundingClientRect()
      setPos(
        place(
          {
            left: r.left,
            right: r.left + SURFACE_W + 24,
            top: r.top,
            bottom: r.bottom,
          },
          { width: window.innerWidth, height: window.innerHeight },
          popRef.current?.scrollHeight ?? 320,
        ),
      )
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: globalThis.PointerEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || triggerRef.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const fromPointer = (e: PointerEvent) => {
    const r = area.current?.getBoundingClientRect()
    if (!r || r.width === 0 || r.height === 0) return
    const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    emit({ h: hsv.h, s, v })
  }

  const onAreaKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02
    const d = { s: 0, v: 0 }
    if (e.key === 'ArrowRight') d.s = step
    else if (e.key === 'ArrowLeft') d.s = -step
    else if (e.key === 'ArrowUp') d.v = step
    else if (e.key === 'ArrowDown') d.v = -step
    else return
    e.preventDefault()
    emit({
      h: hsv.h,
      s: Math.min(1, Math.max(0, hsv.s + d.s)),
      v: Math.min(1, Math.max(0, hsv.v + d.v)),
    })
  }

  const type = (text: string) => {
    setDraft(text)
    const c = parseColor(text)
    if (!c) {
      setBad(text.trim() !== '')
      return
    }
    setBad(false)
    setDropped(c.a < 1)
    const next = rgbToHsv(c)
    // Keep the hue the user was on when the colour is grey or black (hue is undefined there).
    setHsv(next.s === 0 || next.v === 0 ? { ...next, h: hsv.h } : next)
    const hex = toHex(c)
    if (hex !== safe) onChange(hex)
  }

  const hueColor = toHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 }))
  const ink = inkOn(safe)

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={`${ariaLabel}: ${safe}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ backgroundColor: safe, color: ink }}
        className={`inline-flex h-10 w-28 shrink-0 items-center justify-center rounded-control border border-border font-mono text-meta transition-[filter] duration-(--dur-fast) hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`}
      >
        {safe}
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popRef}
              role="dialog"
              aria-label={ariaLabel}
              initial={{ opacity: 0, y: reduced ? 0 : -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DUR.panel, ease: EASE }}
              style={
                pos
                  ? { left: pos.left, top: pos.top, bottom: pos.bottom }
                  : { visibility: 'hidden' }
              }
              className="fixed z-50 w-72 space-y-3 rounded-panel border border-border bg-surface p-3 [box-shadow:var(--elev-float)]"
            >
              <div
                ref={area}
                role="slider"
                tabIndex={0}
                aria-label="Saturación y brillo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(hsv.s * 100)}
                aria-valuetext={`Saturación ${Math.round(hsv.s * 100)} %, brillo ${Math.round(hsv.v * 100)} %`}
                onKeyDown={onAreaKey}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  e.currentTarget.focus()
                  fromPointer(e)
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    fromPointer(e)
                }}
                style={{
                  backgroundColor: hueColor,
                  backgroundImage:
                    'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
                }}
                className="relative h-40 w-full cursor-crosshair touch-none rounded-control border border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white [box-shadow:0_0_0_1px_rgb(0_0_0/0.4)]"
                  style={{
                    left: `${hsv.s * 100}%`,
                    top: `${(1 - hsv.v) * 100}%`,
                    backgroundColor: safe,
                  }}
                />
              </div>

              <Slider
                value={Math.round(hsv.h)}
                min={0}
                max={360}
                step={1}
                rail={HUE_RAIL}
                aria-label="Tono"
                className="h-6"
                onChange={(h) => emit({ ...hsv, h })}
              />

              <div className="space-y-1.5">
                <label
                  htmlFor={`${uid}-text`}
                  className="block text-meta font-medium"
                >
                  Valor
                </label>
                <input
                  id={`${uid}-text`}
                  value={draft}
                  onChange={(e) => type(e.target.value)}
                  onBlur={() => {
                    if (bad) {
                      setDraft(safe)
                      setBad(false)
                    }
                  }}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="#1976d2, rgb(25 118 210), hsl(…), oklch(…)"
                  aria-invalid={bad || undefined}
                  aria-describedby={`${uid}-note`}
                  className="h-10 w-full rounded-control border border-border bg-surface px-3 font-mono text-body-lg text-text placeholder:text-muted aria-invalid:border-danger"
                />
                <p
                  id={`${uid}-note`}
                  aria-live="polite"
                  className={`flex items-start gap-1.5 text-meta ${bad ? 'text-danger' : 'text-muted'}`}
                >
                  {bad ? (
                    <>
                      <CircleAlert
                        className="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      Ese valor no es un color. Usa HEX, rgb(), hsl() u oklch().
                    </>
                  ) : dropped ? (
                    'La transparencia se ignora: el acento es opaco.'
                  ) : (
                    'HEX, rgb(), hsl() u oklch().'
                  )}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}
