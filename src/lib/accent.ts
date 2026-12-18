import { createLocalStore } from './localStore'

// Custom theming: one accent color on top of Azul. Light and dark keep every other token; only `accent`
// and `on-accent` change. The choice is a UI convenience of this installation (see ADR 0019 for what goes
// where), cached for public/theme-init.js so there is no flash.

export interface AccentPreset {
  id: string
  label: string
  light: string
  dark: string
}

/** `azul` is the house value: choosing it removes the override. Every pair is at least 4.5:1 on `surface`. */
export const ACCENT_PRESETS: ReadonlyArray<AccentPreset> = [
  { id: 'azul', label: 'Azul', light: '#1976d2', dark: '#4c9ffe' },
  { id: 'violeta', label: 'Violeta', light: '#6d3fd1', dark: '#b79cff' },
  { id: 'verde', label: 'Verde', light: '#1b7f4a', dark: '#5fd394' },
  { id: 'ambar', label: 'Ámbar', light: '#a85200', dark: '#ffb454' },
  { id: 'rosa', label: 'Rosa', light: '#c2185b', dark: '#ff8ab4' },
  { id: 'grafito', label: 'Grafito', light: '#455a64', dark: '#b0bec5' },
]

export const DEFAULT_ACCENT_ID = 'azul'

/** What the user chose: a preset, or one hex used in both themes. */
export type AccentChoice =
  | { kind: 'preset'; id: string }
  | { kind: 'custom'; hex: string }

export const DEFAULT_CHOICE: AccentChoice = {
  kind: 'preset',
  id: DEFAULT_ACCENT_ID,
}

const SURFACE = { light: '#ffffff', dark: '#111c2e' }

export function isHex(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value)
}

function channel(v: number): number {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  )
}

/** WCAG contrast ratio between two `#rrggbb` colors. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** White or the dark ink, whichever reads better on this fill. */
export function onColor(fill: string): string {
  return contrast(fill, '#ffffff') >= contrast(fill, '#0a1220')
    ? '#ffffff'
    : '#0a1220'
}

export interface ResolvedAccent {
  light: string
  dark: string
  onLight: string
  onDark: string
}

/** Concrete colors for a choice; null when it is the house default (no override) or invalid. */
export function resolveAccent(choice: AccentChoice): ResolvedAccent | null {
  let light: string
  let dark: string
  if (choice.kind === 'preset') {
    const preset = ACCENT_PRESETS.find((p) => p.id === choice.id)
    if (!preset || preset.id === DEFAULT_ACCENT_ID) return null
    ;[light, dark] = [preset.light, preset.dark]
  } else {
    if (!isHex(choice.hex)) return null
    light = dark = choice.hex.toLowerCase()
  }
  return { light, dark, onLight: onColor(light), onDark: onColor(dark) }
}

/** Contrast of the accent as text on a card, per theme. Under 4.5 the text is hard to read. */
export function accentContrast(resolved: ResolvedAccent): {
  light: number
  dark: number
} {
  return {
    light: contrast(resolved.light, SURFACE.light),
    dark: contrast(resolved.dark, SURFACE.dark),
  }
}

export const MIN_TEXT_CONTRAST = 4.5

/** The rule applied above the kit's own: `html:root` outranks `:root` and `:root.dark` wherever the sheet loads. */
export function accentCss(resolved: ResolvedAccent): string {
  return (
    `html:root{--accent:${resolved.light};--on-accent:${resolved.onLight};--bg:color-mix(in srgb, ${resolved.light} 16%, #ffffff)}` +
    `html:root.dark,html:root[data-theme="dark"]{--accent:${resolved.dark};--on-accent:${resolved.onDark};--bg:color-mix(in srgb, ${resolved.dark} 16%, #0a1220)}`
  )
}

const STYLE_ID = 'vt-accent'
const CACHE_KEY = 'voicetalk.accent-resolved'

function parseChoice(raw: unknown): AccentChoice | null {
  if (typeof raw !== 'object' || raw === null) return null
  const v = raw as Record<string, unknown>
  if (v.kind === 'preset' && typeof v.id === 'string') {
    return ACCENT_PRESETS.some((p) => p.id === v.id)
      ? { kind: 'preset', id: v.id }
      : null
  }
  if (v.kind === 'custom' && typeof v.hex === 'string' && isHex(v.hex))
    return { kind: 'custom', hex: v.hex.toLowerCase() }
  return null
}

export const accentStore = createLocalStore<AccentChoice>(
  'voicetalk.accent',
  DEFAULT_CHOICE,
  parseChoice,
)

/** Paints the choice and keeps the pre-paint cache in step. */
export function applyAccent(choice: AccentChoice): void {
  const resolved = resolveAccent(choice)
  let tag = document.getElementById(STYLE_ID)
  if (!resolved) {
    tag?.remove()
  } else {
    if (!tag) {
      tag = document.createElement('style')
      tag.id = STYLE_ID
      document.head.append(tag)
    }
    tag.textContent = accentCss(resolved)
  }
  try {
    if (resolved) localStorage.setItem(CACHE_KEY, JSON.stringify(resolved))
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    // Storage blocked: the accent still applies for this session.
  }
}

/** Optional custom background image as a data URL, applied over the theme background. */
export const bgImageStore = createLocalStore<string>(
  'voicetalk.bg-image',
  '',
  (raw) => (typeof raw === 'string' && raw !== '' ? raw : null),
)

export function applyBackgroundImage(dataUrl: string): void {
  const root = document.documentElement
  if (dataUrl) root.style.setProperty('--vt-bg-image', `url("${dataUrl}")`)
  else root.style.removeProperty('--vt-bg-image')
}
