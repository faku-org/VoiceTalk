// Visual blocks of a summary. The model does not write UI code: it picks from this closed catalog and the webview
// draws it (same idea as generative-UI specs). Anything outside the catalog, or malformed, is dropped one block at a
// time, so a bad chart never costs the summary.

import { z } from 'zod'

const label = z.string().trim().min(1).max(40)

const point = z.object({
  label,
  value: z.number().finite().min(-1e12).max(1e12),
})

export const visualSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('chart'),
    kind: z.enum(['bar', 'line', 'pie']),
    title: z.string().trim().min(1).max(80),
    /** What the values are: "€", "kg", "%". Free, short. */
    unit: z.string().trim().max(12).optional(),
    points: z.array(point).min(2).max(12),
  }),
  z.object({
    type: z.literal('stats'),
    title: z.string().trim().max(80).optional(),
    items: z
      .array(
        z.object({
          label,
          value: z.string().trim().min(1).max(40),
          note: z.string().trim().max(80).optional(),
        }),
      )
      .min(1)
      .max(6),
  }),
  z.object({
    type: z.literal('flow'),
    title: z.string().trim().max(80).optional(),
    steps: z.array(z.string().trim().min(1).max(60)).min(2).max(8),
  }),
])

export type Visual = z.infer<typeof visualSchema>

export const MAX_VISUALS = 3

/** Valid blocks only, in order, at most MAX_VISUALS. Never throws. */
export function parseVisuals(raw: unknown): Visual[] {
  if (!Array.isArray(raw)) return []
  const out: Visual[] = []
  for (const item of raw) {
    const parsed = visualSchema.safeParse(item)
    if (parsed.success) out.push(parsed.data)
    if (out.length === MAX_VISUALS) break
  }
  return out
}

/** Prompt fragment shared by the summary prompts. */
export const VISUALS_RULES = `- "visuals": lista de bloques para dibujar, normalmente vacía. Úsala solo si el texto trae cifras concretas (gastos, ingresos, medidas) o una secuencia clara de pasos; nunca inventes cifras. Cada bloque es uno de:
  {"type":"chart","kind":"bar"|"line"|"pie","title":"...","unit":"€","points":[{"label":"Alquiler","value":600}]}
  {"type":"stats","items":[{"label":"Total","value":"1.200 €","note":"opcional"}]}
  {"type":"flow","title":"...","steps":["Paso uno","Paso dos"]}`
