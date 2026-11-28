// Visual blocks of a journal summary, as core stores them (core/src/notes/visuals.ts). The model picks from this
// closed catalog and the screen draws it; the webview validates again because the JSON comes from a model.

export type ChartKind = 'bar' | 'line' | 'pie'

export interface ChartPoint {
  label: string
  value: number
}

export type Visual =
  | {
      type: 'chart'
      kind: ChartKind
      title: string
      unit: string
      points: ChartPoint[]
    }
  | {
      type: 'stats'
      title: string
      items: Array<{ label: string; value: string; note: string }>
    }
  | { type: 'flow'; title: string; steps: string[] }

const MAX_VISUALS = 3

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() !== '' && v.trim().length <= max
    ? v.trim()
    : null

const optional = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''

function parseOne(raw: unknown): Visual | null {
  if (!isRecord(raw)) return null
  if (raw.type === 'chart') {
    const title = text(raw.title, 80)
    const kind = raw.kind
    if (!title || (kind !== 'bar' && kind !== 'line' && kind !== 'pie'))
      return null
    if (!Array.isArray(raw.points)) return null
    const points = raw.points.flatMap((p): ChartPoint[] => {
      if (!isRecord(p)) return []
      const label = text(p.label, 40)
      return label && typeof p.value === 'number' && Number.isFinite(p.value)
        ? [{ label, value: p.value }]
        : []
    })
    if (points.length < 2 || points.length > 12) return null
    // A pie of negative numbers means nothing.
    if (kind === 'pie' && points.some((p) => p.value < 0)) return null
    return { type: 'chart', kind, title, unit: optional(raw.unit, 12), points }
  }
  if (raw.type === 'stats') {
    if (!Array.isArray(raw.items)) return null
    const items = raw.items.flatMap((i) => {
      if (!isRecord(i)) return []
      const label = text(i.label, 40)
      const value = text(i.value, 40)
      return label && value
        ? [{ label, value, note: optional(i.note, 80) }]
        : []
    })
    if (items.length === 0 || items.length > 6) return null
    return { type: 'stats', title: optional(raw.title, 80), items }
  }
  if (raw.type === 'flow') {
    if (!Array.isArray(raw.steps)) return null
    const steps = raw.steps.flatMap((s) => {
      const step = text(s, 60)
      return step ? [step] : []
    })
    if (steps.length < 2 || steps.length > 8) return null
    return { type: 'flow', title: optional(raw.title, 80), steps }
  }
  return null
}

/** Valid blocks of a JSON array, in order. Anything else is dropped; never throws. */
export function parseVisuals(json: string | null | undefined): Visual[] {
  if (!json) return []
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const out: Visual[] = []
  for (const item of raw) {
    const v = parseOne(item)
    if (v) out.push(v)
    if (out.length === MAX_VISUALS) break
  }
  return out
}

/** Fraction of each point in a pie, summing to 1 (all zeros: even slices). */
export function pieShares(points: ReadonlyArray<ChartPoint>): number[] {
  const total = points.reduce((sum, p) => sum + p.value, 0)
  return points.map((p) => (total > 0 ? p.value / total : 1 / points.length))
}

/** Compact number for a label: 1.200, 3,5 k is not needed here, just trim trailing zeros. */
const NUMBER = new Intl.NumberFormat('es', { maximumFractionDigits: 2 })

export function formatValue(value: number, unit: string): string {
  const n = NUMBER.format(value)
  return unit ? `${n} ${unit}` : n
}
