import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { valueAt } from '@/lib/sliderValue'

/**
 * Styled range input: track, filled part, thumb, focus ring, keyboard (arrows, PageUp/PageDown, Home/End) and
 * pointer drag. `role="slider"` with the value in `aria-valuenow`; label it with `aria-labelledby` (a
 * `<label htmlFor>` does not reach a div, so pass the label's id).
 */
export function Slider({
  id,
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.05,
  disabled = false,
  'aria-labelledby': labelledBy,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  className = '',
  rail,
}: {
  /** CSS background for the track (a gradient): drops the filled part. */
  rail?: string
  id?: string
  value: number
  onChange: (next: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  'aria-labelledby'?: string
  'aria-label'?: string
  'aria-describedby'?: string
  className?: string
}) {
  const track = useRef<HTMLDivElement>(null)
  const ratio = max === min ? 0 : (value - min) / (max - min)
  const pct = `${Math.min(1, Math.max(0, ratio)) * 100}%`

  const fromPointer = (e: PointerEvent) => {
    const rect = track.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const next = valueAt((e.clientX - rect.left) / rect.width, min, max, step)
    if (next !== value) onChange(next)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled) return
    const big = (max - min) / 10
    let next: number | null = null
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = value + step
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = value - step
        break
      case 'PageUp':
        next = value + big
        break
      case 'PageDown':
        next = value - big
        break
      case 'Home':
        next = min
        break
      case 'End':
        next = max
        break
    }
    if (next === null) return
    e.preventDefault()
    const clamped = valueAt((next - min) / (max - min), min, max, step)
    if (clamped !== value) onChange(clamped)
  }

  return (
    <div
      id={id}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-disabled={disabled || undefined}
      aria-labelledby={labelledBy}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (disabled) return
        e.currentTarget.setPointerCapture(e.pointerId)
        e.currentTarget.focus()
        fromPointer(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e)
      }}
      className={`group relative flex h-10 min-w-0 cursor-pointer touch-none items-center rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${className}`}
    >
      <div
        ref={track}
        className="relative h-1.5 w-full rounded-full bg-surface-3"
        style={rail ? { background: rail } : undefined}
      >
        {!rail && (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-accent"
            style={{ width: pct }}
          />
        )}
        <div
          className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-surface transition-transform duration-(--dur-fast) group-hover:scale-110 group-active:scale-95"
          style={{ left: pct }}
        />
      </div>
    </div>
  )
}
