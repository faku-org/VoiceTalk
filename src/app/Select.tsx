import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import { DUR, EASE } from '@/lib/motion'
import { MAX_LIST, place, type Placement } from '@/lib/placement'

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  /** Second line in the list, `meta` / `muted`. */
  hint?: string
  /** Leading mark (a brand logo, an icon). Decorative. */
  icon?: ReactNode
  disabled?: boolean
}

/**
 * Accessible listbox that replaces the native `<select>`: a combobox button, a popover in a portal that flips
 * when there is no room, arrows / Home / End / typeahead / Enter / Esc, and the design system's surfaces.
 * Works with `<label htmlFor={id}>` like the control it replaces.
 */
export function Select<T extends string = string>({
  id,
  value,
  onChange,
  options,
  placeholder = 'Elegir…',
  disabled = false,
  className = '',
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: {
  id?: string
  value: T
  onChange: (next: T) => void
  options: ReadonlyArray<SelectOption<T>>
  placeholder?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  const reduced = useReducedMotion()
  const uid = useId()
  const listId = `${uid}-list`
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState<Placement | null>(null)

  const selected = options.findIndex((o) => o.value === value)
  const current = selected >= 0 ? options[selected] : undefined
  const enabled = useMemo(
    () => options.flatMap((o, i) => (o.disabled ? [] : [i])),
    [options],
  )

  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])

  const openList = () => {
    if (disabled) return
    setActive(selected >= 0 ? selected : (enabled[0] ?? -1))
    setOpen(true)
  }

  const choose = (index: number) => {
    const option = options[index]
    if (!option || option.disabled) return
    if (option.value !== value) onChange(option.value)
    close(true)
  }

  // Position under the trigger; measured after the list renders so the flip knows its real height.
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      setPos(
        place(
          trigger.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
          listRef.current?.scrollHeight ?? MAX_LIST,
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

  // Click outside closes; the trigger handles its own toggle.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (listRef.current?.contains(t) || triggerRef.current?.contains(t))
        return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  // Keep the active option in view while moving with the keyboard.
  useEffect(() => {
    if (!open || active < 0) return
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const move = (delta: 1 | -1) => {
    if (enabled.length === 0) return
    const at = enabled.indexOf(active)
    const next =
      at < 0
        ? delta === 1
          ? 0
          : enabled.length - 1
        : Math.min(enabled.length - 1, Math.max(0, at + delta))
    setActive(enabled[next]!)
  }

  const typeahead = (char: string) => {
    const now = Date.now()
    const t = typed.current
    t.text = now - t.at > 600 ? char : t.text + char
    t.at = now
    const needle = t.text.toLowerCase()
    const from = Math.max(0, enabled.indexOf(active))
    const order = [...enabled.slice(from + 1), ...enabled.slice(0, from + 1)]
    const hit = order.find((i) =>
      options[i]!.label.toLowerCase().startsWith(needle),
    )
    if (hit !== undefined) {
      if (open) setActive(hit)
      else if (options[hit]!.value !== value) onChange(options[hit]!.value)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault()
        if (!open) openList()
        else move(e.key === 'ArrowDown' ? 1 : -1)
        break
      case 'Home':
      case 'End':
        if (!open) return
        e.preventDefault()
        setActive(
          (e.key === 'Home' ? enabled[0] : enabled[enabled.length - 1]) ?? -1,
        )
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (!open) openList()
        else choose(active)
        break
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          close(true)
        }
        break
      case 'Tab':
        if (open) setOpen(false)
        break
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)
          typeahead(e.key)
    }
  }

  const style = pos
    ? {
        left: pos.left,
        width: pos.width,
        top: pos.top,
        bottom: pos.bottom,
        maxHeight: pos.maxHeight,
      }
    : ({ visibility: 'hidden' } as const)

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && active >= 0 ? `${uid}-opt-${active}` : undefined
        }
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        disabled={disabled}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={onKeyDown}
        className={`flex h-10 w-full min-w-0 items-center gap-2 rounded-control border border-border bg-surface px-3 text-left text-body-lg text-text transition-colors duration-(--dur-fast) hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 aria-invalid:border-danger ${className}`}
      >
        {current?.icon && (
          <span className="grid size-5 shrink-0 place-items-center text-muted">
            {current.icon}
          </span>
        )}
        <span
          className={`min-w-0 flex-1 truncate ${current ? '' : 'text-muted'}`}
        >
          {current ? current.label : placeholder}
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-muted transition-transform duration-(--dur-fast) ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              initial={{ opacity: 0, y: reduced ? 0 : -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DUR.fast, ease: EASE }}
              style={style}
              className="fixed z-50 overflow-y-auto rounded-panel border border-border bg-surface p-1 [box-shadow:var(--elev-float)]"
            >
              {options.map((o, i) => {
                const isSelected = i === selected
                return (
                  <li
                    key={o.value}
                    id={`${uid}-opt-${i}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={o.disabled || undefined}
                    data-index={i}
                    onPointerEnter={() => !o.disabled && setActive(i)}
                    onClick={() => choose(i)}
                    className={`flex cursor-pointer items-center gap-2 rounded-control px-2.5 py-2 text-body-lg ${
                      i === active ? 'bg-surface-2' : ''
                    } ${o.disabled ? 'cursor-not-allowed opacity-50' : ''} ${
                      isSelected ? 'text-accent' : 'text-text'
                    }`}
                  >
                    {o.icon && (
                      <span className="grid size-5 shrink-0 place-items-center text-muted">
                        {o.icon}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{o.label}</span>
                      {o.hint && (
                        <span className="block truncate text-meta text-muted">
                          {o.hint}
                        </span>
                      )}
                    </span>
                    {isSelected && (
                      <Check className="size-4 shrink-0" aria-hidden="true" />
                    )}
                  </li>
                )
              })}
              {options.length === 0 && (
                <li className="px-2.5 py-2 text-body text-muted">
                  Sin opciones.
                </li>
              )}
            </motion.ul>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}
