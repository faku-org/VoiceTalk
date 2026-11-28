// The numbers behind the dictation effect (Murmur): a mound of dots along the bottom edge that rises with the
// voice. Pure, so it can be tested; the canvas only draws what this returns.

export interface MoundShape {
  /** Height of the mound at rest, px. */
  rest: number
  /** Height at full voice, px. */
  height: number
  /** Share of the width the mound spans, 0..1. */
  width: number
  /** How wide the crest is, 0..1 of the half width. */
  spread: number
}

export const MURMUR: MoundShape = {
  rest: 13,
  height: 48,
  width: 0.88,
  spread: 0.2,
}

/** A cheap smooth noise in -1..1 for column `i` at time `t` seconds; no state, so it is repeatable. */
export function wobble(i: number, t: number): number {
  return (
    0.6 * Math.sin(t * 2.1 + i * 1.7) + 0.4 * Math.sin(t * 3.7 - i * 0.9 + 1.3)
  )
}

/**
 * Column heights for `n` columns. `level` is the voice 0..1. The crest follows the voice and widens with it; the
 * rest height is a low swell that never reaches zero, so the card never looks empty.
 */
export function columnHeights(
  n: number,
  level: number,
  t: number,
  shape: MoundShape = MURMUR,
): number[] {
  const v = Math.min(1, Math.max(0, level))
  const sigma = Math.max(0.12, shape.spread + 0.3 * v)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1
    const envelope = Math.exp(-((u / sigma) ** 2))
    const swell = shape.rest * (0.55 + 0.45 * envelope)
    const crest = (shape.height - shape.rest) * v * envelope
    const h = swell + crest * (0.8 + 0.2 * wobble(i, t))
    out.push(Math.max(2, Math.min(shape.height, h)))
  }
  return out
}
