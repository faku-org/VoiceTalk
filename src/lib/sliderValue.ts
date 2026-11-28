/** Value for a pointer position on the track, snapped to `step` and kept inside the range. */
export function valueAt(
  ratio: number,
  min: number,
  max: number,
  step: number,
): number {
  const raw = min + Math.min(1, Math.max(0, ratio)) * (max - min)
  const snapped = Math.round((raw - min) / step) * step + min
  // Strip float noise (0.1 + 0.2): steps are decimal.
  const decimals = (String(step).split('.')[1] ?? '').length
  return Math.min(max, Math.max(min, Number(snapped.toFixed(decimals))))
}
