import { useRef, useState } from 'react'
import { CircleCheck, CircleX, LoaderCircle, Plug } from 'lucide-react'
import { gql } from '@/app/coreClient'
import { STYLES } from '@/app/brainPresets'
import { Button, Field, inputClass } from '@/app/ui'
import type { BrainEffort, BrainProvider, BrainStyle } from '@/app/prefsTypes'

const TEST_MUTATION = `mutation ($brain: BrainPreferenceInput!, $prompt: String, $persona: Boolean, $llmUrl: String) {
  testBrain(brain: $brain, prompt: $prompt, persona: $persona, llmUrl: $llmUrl) { ok ms text error provider model }
}`

const CONNECTION_PROMPT = 'Responde solo con la palabra: listo.'
const SAMPLE_PROMPT = 'Cuéntame qué puedes hacer por mí hoy.'
const PROMPT_MAX = 200

interface Probe {
  ok: boolean
  ms: number
  text: string
  error: string | null
  provider: string
  model: string | null
}

/** What is on screen, not what is saved. */
export interface BrainDraft {
  provider: BrainProvider
  model: string
  baseUrl: string
  effort: BrainEffort
  style: BrainStyle
  systemPrompt: string
}

type Slot = 'connection' | BrainStyle | 'custom'
type Result = { state: 'loading' } | { state: 'done'; probe: Probe }

function probe(
  brain: BrainDraft,
  llmUrl: string,
  prompt: string,
  persona: boolean,
): Promise<Probe> {
  return gql<{ testBrain: Probe }>(TEST_MUTATION, {
    brain,
    prompt,
    persona,
    llmUrl: llmUrl || null,
  }).then((d) => d.testBrain)
}

function failed(err: unknown): Probe {
  return {
    ok: false,
    ms: 0,
    text: '',
    error:
      err instanceof Error && err.message
        ? err.message
        : 'No se pudo hablar con el servicio.',
    provider: '',
    model: null,
  }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/**
 * Two checks before saving: does the endpoint answer, and which style (or own instructions) sounds best. Both talk to
 * the brain as it is on screen.
 */
export function BrainTest({
  brain,
  llmUrl,
  disabled,
  onPickStyle,
}: {
  brain: BrainDraft
  /** Unsaved address of the local server. */
  llmUrl: string
  /** There are validation errors: testing them would only fail. */
  disabled: boolean
  onPickStyle: (style: BrainStyle) => void
}) {
  const [results, setResults] = useState<Partial<Record<Slot, Result>>>({})
  const [prompt, setPrompt] = useState(SAMPLE_PROMPT)
  // A newer run replaces an older one that is still waiting.
  const run = useRef(0)
  const hasCustom = brain.systemPrompt.trim() !== ''

  const set = (slot: Slot, result: Result) =>
    setResults((prev) => ({ ...prev, [slot]: result }))

  async function testConnection(): Promise<void> {
    const id = ++run.current
    set('connection', { state: 'loading' })
    const p = await probe(brain, llmUrl, CONNECTION_PROMPT, false).catch(failed)
    if (id === run.current) set('connection', { state: 'done', probe: p })
  }

  async function compare(): Promise<void> {
    const id = ++run.current
    const text = prompt.trim() || SAMPLE_PROMPT
    const slots: Slot[] = [...STYLES.map((s) => s.id), 'custom']
    setResults((prev) => ({
      connection: prev.connection,
      ...Object.fromEntries(
        slots
          .filter((s) => s !== 'custom' || hasCustom)
          .map((s) => [s, { state: 'loading' } as Result]),
      ),
    }))
    await Promise.all(
      slots.map(async (slot) => {
        if (slot === 'custom' && !hasCustom) return
        const variant: BrainDraft =
          slot === 'custom'
            ? brain
            : { ...brain, style: slot as BrainStyle, systemPrompt: '' }
        const p = await probe(variant, llmUrl, text, true).catch(failed)
        if (id === run.current) set(slot, { state: 'done', probe: p })
      }),
    )
  }

  const connection = results.connection
  const comparing = [...STYLES.map((s) => s.id), 'custom'].some(
    (s) => results[s as Slot]?.state === 'loading',
  )

  return (
    <section className="space-y-4" aria-label="Probar el cerebro">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          onClick={() => void testConnection()}
          disabled={disabled || connection?.state === 'loading'}
          aria-busy={connection?.state === 'loading'}
        >
          {connection?.state === 'loading' ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plug className="size-4" aria-hidden="true" />
          )}
          Probar conexión
        </Button>
        <p role="status" className="text-meta">
          {connection?.state === 'done' &&
            (connection.probe.ok ? (
              <span className="flex items-center gap-1.5 text-success">
                <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                Responde en {seconds(connection.probe.ms)}
                {connection.probe.model ? ` · ${connection.probe.model}` : ''}
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-danger">
                <CircleX className="size-4 shrink-0" aria-hidden="true" />
                {connection.probe.error}
              </span>
            ))}
        </p>
      </div>

      <div className="space-y-3 rounded-card border border-border p-4">
        <Field
          label="Comparar estilos"
          htmlFor="brain-compare-prompt"
          hint="Le hace la misma pregunta a cada estilo, y a tus instrucciones propias si las escribiste, para que elijas el que más te gusta."
        >
          <input
            id="brain-compare-prompt"
            className={inputClass}
            value={prompt}
            maxLength={PROMPT_MAX}
            onChange={(e) => setPrompt(e.target.value)}
            spellCheck
          />
        </Field>
        <Button
          onClick={() => void compare()}
          disabled={disabled || comparing}
          aria-busy={comparing}
        >
          {comparing && (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          )}
          Probar estilos
        </Button>

        <div className="grid gap-2 sm:grid-cols-2">
          {STYLES.map((s) => (
            <Outcome
              key={s.id}
              title={s.label}
              result={results[s.id]}
              active={brain.style === s.id}
              action={
                brain.style === s.id ? null : (
                  <Button
                    className="h-8 px-3"
                    onClick={() => onPickStyle(s.id)}
                  >
                    Usar este estilo
                  </Button>
                )
              }
            />
          ))}
          {hasCustom && (
            <Outcome
              title="Tus instrucciones"
              note={`Estilo ${
                STYLES.find((s) => s.id === brain.style)?.label.toLowerCase() ??
                ''
              } más lo que escribiste`}
              result={results.custom}
              active={false}
              action={null}
            />
          )}
        </div>
      </div>
    </section>
  )
}

function Outcome({
  title,
  note,
  result,
  active,
  action,
}: {
  title: string
  note?: string
  result: Result | undefined
  active: boolean
  action: React.ReactNode
}) {
  return (
    <div
      className={`flex min-h-24 flex-col gap-2 rounded-card border p-3 ${
        active ? 'border-accent bg-accent/10' : 'border-border bg-surface'
      }`}
    >
      <p className="flex items-center justify-between gap-2 text-body-lg font-medium">
        {title}
        {active && <span className="text-meta text-accent">En uso</span>}
      </p>
      {note && <p className="text-meta text-muted">{note}</p>}
      {!result && <p className="text-meta text-muted">Sin probar todavía.</p>}
      {result?.state === 'loading' && (
        <p className="flex items-center gap-2 text-meta text-muted">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Pensando…
        </p>
      )}
      {result?.state === 'done' &&
        (result.probe.ok ? (
          <>
            <p className="text-body whitespace-pre-wrap">{result.probe.text}</p>
            <p className="text-meta text-muted">{seconds(result.probe.ms)}</p>
          </>
        ) : (
          <p className="text-meta text-danger">{result.probe.error}</p>
        ))}
      {action && <div className="mt-auto">{action}</div>}
    </div>
  )
}
