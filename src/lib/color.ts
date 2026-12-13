// Colour parsing for the colour picker: HEX (3/4/6/8), rgb()/rgba(), hsl()/hsla() and oklch() in, `#rrggbb` out
// (the accent store keeps opaque hex). Pure functions, no DOM.

export interface Rgba {
  /** 0..255 */
  r: number
  g: number
  b: number
  /** 0..1 */
  a: number
}

export interface Hsv {
  /** 0..360 */
  h: number
  /** 0..1 */
  s: number
  /** 0..1 */
  v: number
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n))

function parseHex(raw: string): Rgba | null {
  const m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(raw)
  if (!m) return null
  let h = m[1]!
  if (h.length <= 4) h = [...h].map((c) => c + c).join('')
  const n = (i: number) => Number.parseInt(h.slice(i, i + 2), 16)
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
}

/** `50%` -> half of `percentOf`; a plain number is returned as it is. */
function num(token: string, percentOf: number): number | null {
  const t = token.trim().toLowerCase()
  if (t === 'none') return 0
  if (t.endsWith('%')) {
    const v = Number(t.slice(0, -1))
    return Number.isFinite(v) ? (v / 100) * percentOf : null
  }
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

function angle(token: string): number | null {
  const t = token.trim().toLowerCase()
  let v: number
  if (t.endsWith('deg')) v = Number(t.slice(0, -3))
  else if (t.endsWith('turn')) v = Number(t.slice(0, -4)) * 360
  else if (t.endsWith('rad')) v = (Number(t.slice(0, -3)) * 180) / Math.PI
  else v = Number(t)
  if (!Number.isFinite(v)) return null
  return ((v % 360) + 360) % 360
}

function alpha(token: string | undefined): number | null {
  if (token === undefined) return 1
  const a = num(token, 1)
  return a === null ? null : clamp(a, 0, 1)
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

function oklchToRgb(
  L: number,
  C: number,
  hDeg: number,
): [number, number, number] {
  const h = (hDeg * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  const gamma = (x: number) => {
    const c = clamp(x, 0, 1)
    return (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255
  }
  return [gamma(lin[0]!), gamma(lin[1]!), gamma(lin[2]!)]
}

function parseFunction(raw: string): Rgba | null {
  const m = /^([a-z]+)\(\s*([^)]*)\)$/i.exec(raw)
  if (!m) return null
  const name = m[1]!.toLowerCase()
  const parts = m[2]!.split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3 || parts.length > 4) return null
  const a = alpha(parts[3])
  if (a === null) return null

  if (name === 'rgb' || name === 'rgba') {
    const c = parts.slice(0, 3).map((p) => num(p, 255))
    if (c.some((v) => v === null)) return null
    const [r, g, b] = c.map((v) => clamp(v!, 0, 255))
    return { r: r!, g: g!, b: b!, a }
  }
  if (name === 'hsl' || name === 'hsla') {
    const h = angle(parts[0]!)
    const s = num(parts[1]!, 1)
    const l = num(parts[2]!, 1)
    if (h === null || s === null || l === null) return null
    // A bare number in s or l is read as a percentage, as legacy `hsl(210, 50, 40)` writers mean it.
    const sat = parts[1]!.includes('%') ? s : s / 100
    const lig = parts[2]!.includes('%') ? l : l / 100
    const [r, g, b] = hslToRgb(h, clamp(sat, 0, 1), clamp(lig, 0, 1))
    return { r, g, b, a }
  }
  if (name === 'oklch') {
    const L = num(parts[0]!, 1)
    const C = num(parts[1]!, 0.4)
    const h = angle(parts[2]!)
    if (L === null || C === null || h === null) return null
    const [r, g, b] = oklchToRgb(clamp(L, 0, 1), Math.max(0, C), h)
    return { r, g, b, a }
  }
  return null
}

/** Any supported notation to RGBA, or null when it is not a colour. */
export function parseColor(input: string): Rgba | null {
  const raw = input.trim()
  if (!raw) return null
  return raw.includes('(') ? parseFunction(raw) : parseHex(raw)
}

const byte = (n: number) => Math.round(clamp(n, 0, 255))
const hex2 = (n: number) => byte(n).toString(16).padStart(2, '0')

/** `#rrggbb`; the alpha is dropped (accents are opaque). */
export function toHex({ r, g, b }: Rgba): string {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`
}

export function rgbToHsv({ r, g, b }: Rgba): Hsv {
  const R = r / 255
  const G = g / 255
  const B = b / 255
  const max = Math.max(R, G, B)
  const d = max - Math.min(R, G, B)
  let h = 0
  if (d !== 0) {
    if (max === R) h = ((G - B) / d) % 6
    else if (max === G) h = (B - R) / d + 2
    else h = (R - G) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

export function hsvToRgb({ h, s, v }: Hsv): Rgba {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255
  }
  return { r: f(5), g: f(3), b: f(1), a: 1 }
}
