import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { CircleAlert, type LucideIcon } from 'lucide-react'
import type { Issue } from '@/features/preferences/validation'

// Small set of shared primitives. Roles come from @wefaber/tokens
// (bg-surface, text-muted, border-border, bg-accent...); no raw colors.

type Variant = 'primary' | 'secondary' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:brightness-110',
  secondary: 'border border-border bg-surface text-text hover:bg-surface-2',
  ghost: 'text-muted hover:bg-surface-2 hover:text-text',
}

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-control px-4 text-body-lg font-medium transition-[background-color,filter] duration-(--dur-fast) ease-standard aria-busy:opacity-70 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  )
}

export const inputClass =
  'h-10 w-full rounded-control border border-border bg-surface px-3 text-body-lg text-text placeholder:text-muted aria-invalid:border-danger'

/**
 * One labelled field. It stops at a readable width: a short value (a model, an address) does not need the whole
 * page. `wide` is for text areas.
 */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  wide = false,
  children,
}: {
  label: string
  hint?: string
  error?: string | null
  htmlFor: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className={`space-y-1.5 ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
      <label htmlFor={htmlFor} className="block text-body-lg font-medium">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${htmlFor}-hint`} className="text-meta text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${htmlFor}-error`} className="text-meta text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** Live summary above the submit button; the button itself is never disabled. */
export function IssueSummary({ issues }: { issues: Issue[] }) {
  return (
    <div aria-live="polite" className="min-h-0">
      {issues.length > 0 && (
        <div className="flex items-start gap-2 text-body text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">
              {issues.length === 1
                ? 'Hay 1 dato por corregir:'
                : `Hay ${issues.length} datos por corregir:`}
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {issues.map((issue) => (
                <li key={issue.field}>{issue.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  labelledBy,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  labelledBy: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-border transition-colors duration-(--dur-fast) ${checked ? 'bg-accent' : 'bg-surface-3'}`}
    >
      <span
        className={`size-4 rounded-full bg-surface shadow-sm transition-transform duration-(--dur-fast) ease-standard ${checked ? 'translate-x-6' : 'translate-x-1'}`}
      />
    </button>
  )
}

/** Pill navigation between sibling sections of one screen. Controlled; the caller renders the panel. */
export function SubTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix,
}: {
  items: ReadonlyArray<{ id: T; label: string }>
  value: T
  onChange: (next: T) => void
  label: string
  /** Panels carry `id={`${idPrefix}-panel`}` and `aria-labelledby={`${idPrefix}-${value}`}`. */
  idPrefix: string
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex flex-wrap gap-1 rounded-full border border-border bg-surface p-1"
    >
      {items.map((item) => {
        const active = item.id === value
        return (
          <button
            key={item.id}
            id={`${idPrefix}-${item.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`${idPrefix}-panel`}
            onClick={() => onChange(item.id)}
            className={`h-8 rounded-full px-4 text-body-lg font-medium transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active
                ? 'bg-accent/10 text-accent'
                : 'text-muted hover:bg-surface-2 hover:text-text'
            }`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Blur that fades in over content scrolling under a bar (CSS in index.css). Place it as the first child of a
 * positioned bar; `side` is the bar's edge the content meets. Decorative: it takes no clicks.
 */
export function GradientBlur({
  side,
  className = '',
}: {
  side: 'top' | 'bottom'
  className?: string
}) {
  return (
    <div aria-hidden="true" className={`gblur gblur-${side} ${className}`}>
      <i />
      <i />
      <i />
      <i />
      <i />
    </div>
  )
}

export function SectionTitle({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <header>
      <h2 className="text-h2 font-semibold tracking-tight">{title}</h2>
      {description && (
        <p className="mt-1 text-body-lg text-muted">{description}</p>
      )}
    </header>
  )
}

export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Session actions (start, pause, end): the 44 px touch row shared by the call and the journal. */
export const actionClass = `inline-flex h-row-touch items-center justify-center gap-2 rounded-control px-5 text-body-lg font-medium transition-[background-color,filter,opacity] duration-(--dur-fast) ease-standard disabled:opacity-50 ${focusRing}`

/** What Ether is doing now: icon + word, and the clock when there is one. Same line in the call and the journal. */
export function SessionStatus({
  icon: Icon,
  word,
  clock,
}: {
  icon: LucideIcon
  word: string
  clock?: string | null
}) {
  return (
    <p
      role="status"
      className="flex items-center gap-2 text-body-lg font-medium"
    >
      <Icon className="size-4 text-muted" aria-hidden="true" />
      {word}
      {clock && (
        <span className="tabular-nums text-muted" aria-label="Duración">
          {clock}
        </span>
      )}
    </p>
  )
}
