import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { formatValue, pieShares, type ChartPoint, type Visual } from './visuals'

// One hue, stepped: a series of the same accent reads in both themes and never relies on color alone (every point
// carries its label and value).
const shade = (i: number, n: number) =>
  `color-mix(in srgb, var(--accent) ${Math.round(100 - (i / Math.max(n - 1, 1)) * 72)}%, var(--surface-3))`

const W = 320
const H = 140

function Bars({ points, unit }: { points: ChartPoint[]; unit: string }) {
  const max = Math.max(...points.map((p) => Math.abs(p.value)), 1)
  return (
    <ul className="space-y-1.5">
      {points.map((p, i) => (
        <li key={`${p.label}-${i}`} className="space-y-0.5">
          <div className="flex items-baseline justify-between gap-3 text-meta">
            <span className="min-w-0 truncate">{p.label}</span>
            <span className="shrink-0 tabular-nums text-muted">
              {formatValue(p.value, unit)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-3">
            <div
              className="h-full rounded-full bg-accent"
              style={{ width: `${(Math.abs(p.value) / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

function Line({ points, unit }: { points: ChartPoint[]; unit: string }) {
  const values = points.map((p) => p.value)
  const lo = Math.min(...values, 0)
  const hi = Math.max(...values, 1)
  const span = hi - lo || 1
  const x = (i: number) => 12 + (i / (points.length - 1)) * (W - 24)
  const y = (v: number) => 10 + (1 - (v - lo) / span) * (H - 20)
  const path = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`,
    )
    .join(' ')
  return (
    <div className="space-y-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-36 w-full"
        role="img"
        aria-label={points
          .map((p) => `${p.label}: ${formatValue(p.value, unit)}`)
          .join(', ')}
      >
        <path
          d={path}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {points.map((p, i) => (
          <circle
            key={`${p.label}-${i}`}
            cx={x(i)}
            cy={y(p.value)}
            r="3.5"
            fill="var(--accent)"
          />
        ))}
      </svg>
      <div className="flex justify-between gap-2 text-meta text-muted">
        <span className="min-w-0 truncate">{points[0]!.label}</span>
        <span className="min-w-0 truncate text-right">
          {points[points.length - 1]!.label}
        </span>
      </div>
    </div>
  )
}

function Pie({ points, unit }: { points: ChartPoint[]; unit: string }) {
  const shares = pieShares(points)
  const R = 15.9155 // circumference 100: dash lengths are percentages
  // Each slice starts where the previous one ended (offset 25 = twelve o'clock).
  const offsets = shares.map(
    (_, i) => 25 - shares.slice(0, i).reduce((sum, v) => sum + v * 100, 0),
  )
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 42 42" className="size-32 shrink-0" aria-hidden="true">
        <circle
          cx="21"
          cy="21"
          r={R}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth="6"
        />
        {shares.map((share, i) => {
          const dash = share * 100
          return (
            <circle
              key={`${points[i]!.label}-${i}`}
              cx="21"
              cy="21"
              r={R}
              fill="none"
              stroke={shade(i, points.length)}
              strokeWidth="6"
              strokeDasharray={`${Math.max(dash - (shares.length > 1 ? 0.8 : 0), 0)} ${100 - Math.max(dash - (shares.length > 1 ? 0.8 : 0), 0)}`}
              strokeDashoffset={offsets[i]}
            />
          )
        })}
      </svg>
      <ul className="min-w-0 flex-1 space-y-1 text-meta">
        {points.map((p, i) => (
          <li key={`${p.label}-${i}`} className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: shade(i, points.length) }}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <span className="shrink-0 tabular-nums text-muted">
              {formatValue(p.value, unit)} · {Math.round(shares[i]! * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="space-y-3 rounded-card border border-border bg-surface p-4">
      {title && (
        <figcaption className="text-body-lg font-medium">{title}</figcaption>
      )}
      {children}
    </figure>
  )
}

function Block({ visual }: { visual: Visual }) {
  if (visual.type === 'chart') {
    return (
      <Card title={visual.title}>
        {visual.kind === 'bar' && (
          <Bars points={visual.points} unit={visual.unit} />
        )}
        {visual.kind === 'line' && (
          <Line points={visual.points} unit={visual.unit} />
        )}
        {visual.kind === 'pie' && (
          <Pie points={visual.points} unit={visual.unit} />
        )}
      </Card>
    )
  }
  if (visual.type === 'stats') {
    return (
      <Card title={visual.title}>
        <dl className="grid gap-3 sm:grid-cols-2">
          {visual.items.map((item, i) => (
            <div key={`${item.label}-${i}`} className="space-y-0.5">
              <dt className="text-meta text-muted">{item.label}</dt>
              <dd className="text-h3 font-semibold tabular-nums">
                {item.value}
              </dd>
              {item.note && (
                <dd className="text-meta text-muted">{item.note}</dd>
              )}
            </div>
          ))}
        </dl>
      </Card>
    )
  }
  return (
    <Card title={visual.title}>
      <ol className="flex flex-wrap items-center gap-2">
        {visual.steps.map((step, i) => (
          <li key={`${step}-${i}`} className="flex items-center gap-2">
            <span className="rounded-control border border-border bg-surface-2 px-3 py-1.5 text-body">
              <span className="mr-2 text-meta tabular-nums text-muted">
                {i + 1}
              </span>
              {step}
            </span>
            {i < visual.steps.length - 1 && (
              <ArrowRight
                className="size-4 shrink-0 text-muted"
                aria-hidden="true"
              />
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}

/** What the model chose to draw for this journal: charts, key figures and step flows. */
export function Visuals({ visuals }: { visuals: ReadonlyArray<Visual> }) {
  if (visuals.length === 0) return null
  return (
    <div className="space-y-3">
      {visuals.map((v, i) => (
        <Block key={i} visual={v} />
      ))}
    </div>
  )
}
