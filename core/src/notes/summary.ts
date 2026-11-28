import { z } from 'zod'
import type { ChatMessage, ChatProvider } from '../llm/index.ts'
import { complete, formatLines, jsonObjects, type Line } from './decision.ts'
import {
  CALL_SOURCE,
  JOURNAL_SOURCE,
  platformLabel,
} from '../capture/platforms.ts'
import type { SpeakerId, Summary } from './types.ts'
import { VISUALS_RULES, parseVisuals } from './visuals.ts'

const list = z.array(z.string().trim().min(1).max(300)).max(8)

/** Contract of the summary model. Lists are optional: a short chat may raise nothing. */
export const summarySchema = z.object({
  summary: z.string().trim().min(1).max(1200),
  open_questions: list.optional(),
  raised: list.optional(),
  // Checked one by one in parseVisuals: a bad block must not sink the summary.
  visuals: z.array(z.unknown()).max(12).optional().catch(undefined),
})

export type SummaryDraft = Pick<
  Summary,
  'summary' | 'openQuestions' | 'raised' | 'visuals'
>

export const SUMMARY_PROMPT = `Eres el modelo que resume conversaciones de VoiceTalk. Recibes la transcripción completa de una conversación por voz entre el usuario y el agente.
Escribe en español neutro, con tono cálido y sencillo, sin juzgar ni diagnosticar. Usa "tú" si necesitas dirigirte a alguien; nunca uses voseo.
Responde solo con un JSON con estas claves:
- "summary": dos o tres frases sobre de qué se habló.
- "open_questions": lista de preguntas que quedaron sin responder o temas que conviene retomar (puede ser vacía).
- "raised": lista de temas, personas o asuntos que salieron en la conversación (puede ser vacía).
${VISUALS_RULES}
No inventes nada que no esté en la transcripción.
Ejemplo:
Usuario: Mañana tengo la entrevista y estoy nervioso.
Agente: Es normal. ¿Quieres repasar las preguntas?
Usuario: Sí, pero antes dime cómo respirar para calmarme.
{"summary":"El usuario habló de su entrevista de mañana y de sus nervios. Pidió una técnica de respiración.","open_questions":["Repasar las preguntas de la entrevista."],"raised":["Entrevista de trabajo","Nervios"]}`

/** Same contract as SUMMARY_PROMPT, for a call captured from another app (ADR 0009): no agent, other people. */
export const CAPTURE_SUMMARY_PROMPT = `Eres el modelo que resume llamadas de VoiceTalk. Recibes la transcripción de una llamada que el usuario tuvo en otra aplicación. "Usuario" es quien usa VoiceTalk; el resto de las voces llega mezclado en un solo canal con el nombre de la aplicación, así que no distingas personas ni inventes quién dijo qué.
Escribe en español neutro, con tono sencillo y sin juzgar. Usa "tú" si necesitas dirigirte a alguien; nunca uses voseo.
Responde solo con un JSON con estas claves:
- "summary": dos o tres frases sobre de qué se habló y qué se acordó.
- "open_questions": lista de pendientes, tareas o preguntas sin resolver (puede ser vacía).
- "raised": lista de temas, personas o asuntos que salieron (puede ser vacía).
${VISUALS_RULES}
No inventes nada que no esté en la transcripción.
Ejemplo:
Usuario: ¿Quedamos el jueves para revisar el presupuesto?
Zoom: Sí, pero antes necesito los números de ventas.
Usuario: Te los mando mañana.
{"summary":"Acordaron revisar el presupuesto el jueves. El usuario enviará mañana los números de ventas.","open_questions":["Confirmar la hora de la reunión del jueves."],"raised":["Presupuesto","Números de ventas"]}`

/** Same contract, for a journal session (ADR 0018): the user talked alone, nobody answered. */
export const JOURNAL_SUMMARY_PROMPT = `Eres el modelo que resume entradas de diario de VoiceTalk. Recibes lo que el usuario dijo en voz alta (o escribió) hablando consigo mismo; nadie le respondió.
Escribe en español neutro, con tono cálido y sencillo, sin juzgar ni diagnosticar. Usa "tú" si necesitas dirigirte a alguien; nunca uses voseo.
Responde solo con un JSON con estas claves:
- "summary": dos o tres frases sobre lo que el usuario contó, pensó o sintió.
- "open_questions": lista de dudas, decisiones pendientes o cosas que dijo que quería hacer (puede ser vacía).
- "raised": lista de temas, personas o asuntos que mencionó (puede ser vacía).
${VISUALS_RULES}
No inventes nada que no esté en la transcripción.
Ejemplo:
Usuario: Hoy terminé el informe, pero sigo dudando si le digo a Marta que me cambie de equipo.
Usuario: Tengo que decidirme antes del viernes.
{"summary":"El usuario terminó su informe. Duda si pedirle a Marta un cambio de equipo y quiere decidirlo antes del viernes.","open_questions":["Decidir si pedir el cambio de equipo antes del viernes."],"raised":["Informe","Marta","Cambio de equipo"]}`

/** The model sees at most this many characters of transcript (the local context is 8k tokens). */
export const SUMMARY_MAX_CHARS = 8000
export const SUMMARY_MAX_TOKENS = 800
export const SUMMARY_TIMEOUT_MS = 60_000

function clip(lines: Line[]): string {
  const text = formatLines(lines)
  return text.length <= SUMMARY_MAX_CHARS
    ? text
    : `[…]\n${text.slice(text.length - SUMMARY_MAX_CHARS)}`
}

export function summaryMessages(
  lines: Line[],
  source: string = CALL_SOURCE,
): ChatMessage[] {
  return [
    {
      role: 'system',
      content:
        source === CALL_SOURCE
          ? SUMMARY_PROMPT
          : source === JOURNAL_SOURCE
            ? JOURNAL_SUMMARY_PROMPT
            : CAPTURE_SUMMARY_PROMPT,
    },
    { role: 'user', content: clip(lines) },
  ]
}

export function parseSummary(text: string): SummaryDraft | null {
  for (const raw of jsonObjects(text)) {
    const parsed = summarySchema.safeParse(raw)
    if (parsed.success)
      return {
        summary: parsed.data.summary,
        openQuestions: parsed.data.open_questions ?? [],
        raised: parsed.data.raised ?? [],
        visuals: parseVisuals(parsed.data.visuals),
      }
  }
  return null
}

/** Used when the model is down or answers with something unusable. Says only what is certain. */
export function fallbackSummary(lines: Line[]): SummaryDraft {
  const user = lines.filter((l) => l.speaker === 'user')
  const first = user[0]?.text.trim().slice(0, 140)
  return {
    summary: first
      ? `Conversación de ${lines.length} intervenciones. Empezó con: «${first}».`
      : `Conversación de ${lines.length} intervenciones.`,
    openQuestions: [],
    raised: [],
    visuals: [],
  }
}

/** Summary of a finished call. Never throws: any model failure degrades to the fallback. */
export async function summarize(
  llm: ChatProvider | null,
  lines: Line[],
  source: string = CALL_SOURCE,
): Promise<SummaryDraft> {
  if (!llm) return fallbackSummary(lines)
  try {
    const text = await complete(llm, summaryMessages(lines, source), {
      maxTokens: SUMMARY_MAX_TOKENS,
      timeoutMs: SUMMARY_TIMEOUT_MS,
    })
    return parseSummary(text) ?? fallbackSummary(lines)
  } catch {
    return fallbackSummary(lines)
  }
}

const LONG_DATE = new Intl.DateTimeFormat('es', { dateStyle: 'long' })

export const formatDate = (ms: number): string => LONG_DATE.format(new Date(ms))

const WHO: Record<SpeakerId, string> = {
  user: 'usuario',
  agent: 'agente',
  remote: 'otros participantes',
}

const joinNames = (names: string[]): string =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`

/** Title shown in the sessions list: the first user words, or the date. */
export function sessionTitle(lines: Line[], startedAt: number): string {
  const first = lines.find((l) => l.speaker === 'user')?.text.trim()
  if (!first) return `Conversación del ${formatDate(startedAt)}`
  const words = first.split(/\s+/)
  const head = words.slice(0, 8).join(' ')
  return words.length > 8 ? `${head}…` : head
}

/**
 * Body of the external note written at call end: what was said, what stayed open, what came up. Softer than the
 * internal notes, which are plain facts for the model. Carries date, location and speakers so it reads alone.
 */
export function externalNoteBody(input: {
  draft: SummaryDraft
  startedAt: number
  location: string
  speakers: SpeakerId[]
  /** Session source; a captured call or a Discord session is named after its platform. */
  source?: string
  /** Real names of a multi-speaker session. Replace the generic usuario and agente. */
  names?: string[]
}): string {
  const { draft } = input
  const journal = input.source === JOURNAL_SOURCE
  const captured = input.source && input.source !== CALL_SOURCE && !journal
  const who = input.names?.length
    ? input.names
    : input.speakers.map((s) => WHO[s])
  const head = [
    formatDate(input.startedAt),
    input.location.trim() || null,
    journal ? null : `con ${joinNames(who)}`,
  ]
    .filter(Boolean)
    .join(' · ')
  const parts = [
    `${journal ? 'Diario' : captured ? `Llamada en ${platformLabel(input.source!)}` : 'Conversación'}: ${head}.`,
    draft.summary,
  ]
  if (draft.openQuestions.length)
    parts.push(
      `Quedó pendiente:\n${draft.openQuestions.map((q) => `- ${q}`).join('\n')}`,
    )
  if (draft.raised.length)
    parts.push(
      `Salieron estos temas:\n${draft.raised.map((r) => `- ${r}`).join('\n')}`,
    )
  return parts.join('\n\n')
}
