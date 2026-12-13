import { useId, useRef, type KeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import type { LucideIcon } from 'lucide-react'
import { DUR, EASE } from '@/lib/motion'

export interface SegmentedItem<T extends string> {
  id: T
  label: string
  icon?: LucideIcon
  disabled?: boolean
}

/**
 * One control for every "pick one of a few" switch: a radiogroup (a value) or a tablist (a panel). The active
 * marker slides to the new item (`layoutId`; instant under reduced motion), the group takes the width of its
 * content and never more than the page, scrolling sideways when it does not fit. Arrow keys move and select.
 *
 * `track` = filled rail with a raised chip (Llamada / Diario). `pill` = bordered pill bar with an accent tint
 * (sub-tabs). Tabs need `idPrefix`: panels carry `id={`${idPrefix}-panel`}`.
 */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
  role = 'radiogroup',
  variant = 'track',
  idPrefix,
  disabled = false,
  className = '',
}: {
  items: ReadonlyArray<SegmentedItem<T>>
  value: T
  onChange: (next: T) => void
  label: string
  role?: 'radiogroup' | 'tablist'
  variant?: 'track' | 'pill'
  idPrefix?: string
  disabled?: boolean
  className?: string
}) {
  const reduced = useReducedMotion()
  const group = useId()
  const refs = useRef(new Map<T, HTMLButtonElement>())
  const tabs = role === 'tablist'
  const pill = variant === 'pill'

  const onKeyDown = (e: KeyboardEvent) => {
    const enabled = items.filter((i) => !i.disabled)
    const at = enabled.findIndex((i) => i.id === value)
    let next: SegmentedItem<T> | undefined
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown')
      next = enabled[(at + 1) % enabled.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = enabled[(at - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') next = enabled[0]
    else if (e.key === 'End') next = enabled[enabled.length - 1]
    if (!next) return
    e.preventDefault()
    onChange(next.id)
    refs.current.get(next.id)?.focus()
  }

  return (
    <div
      role={role}
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`inline-flex w-fit max-w-full overflow-x-auto p-1 ${
        pill
          ? 'gap-1 rounded-full border border-border bg-surface'
          : 'gap-1 rounded-control bg-surface-2'
      } ${className}`}
    >
      {items.map(({ id, label: text, icon: Icon, disabled: off }) => {
        const active = id === value
        return (
          <button
            key={id}
            ref={(node) => {
              if (node) refs.current.set(id, node)
              else refs.current.delete(id)
            }}
            id={tabs && idPrefix ? `${idPrefix}-${id}` : undefined}
            type="button"
            role={tabs ? 'tab' : 'radio'}
            aria-selected={tabs ? active : undefined}
            aria-checked={tabs ? undefined : active}
            aria-controls={tabs && idPrefix ? `${idPrefix}-panel` : undefined}
            tabIndex={active ? 0 : -1}
            disabled={disabled || off}
            onClick={() => onChange(id)}
            className={`relative isolate inline-flex shrink-0 items-center gap-2 px-4 text-body-lg font-medium transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${
              pill ? 'h-8 rounded-full' : 'h-9 rounded-control px-3'
            } ${active ? 'text-accent' : 'text-muted hover:text-text'}`}
          >
            {active && (
              <motion.span
                layoutId={`${group}-marker`}
                aria-hidden="true"
                transition={
                  reduced
                    ? { duration: 0 }
                    : { duration: DUR.layout, ease: EASE }
                }
                className={`absolute inset-0 -z-10 ${
                  pill
                    ? 'rounded-full bg-accent/10'
                    : 'rounded-control bg-surface'
                }`}
              />
            )}
            {Icon && <Icon className="size-4" aria-hidden="true" />}
            {text}
          </button>
        )
      })}
    </div>
  )
}
