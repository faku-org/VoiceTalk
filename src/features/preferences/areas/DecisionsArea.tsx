import { useState } from 'react'
import { Field, SectionTitle, inputClass } from '@/app/ui'
import { Select } from '@/app/Select'
import { Slider } from '@/app/Slider'
import { useLoadedPrefs } from '@/app/prefsContext'
import { PROVIDERS, providerInfo } from '@/app/brainPresets'
import type { BrainProvider } from '@/app/prefsTypes'
import { SaveBar } from '../SaveBar'
import { useAreaSave } from '../useAreaSave'
import {
  collect,
  validateBrainEndpoint,
  validateBrainModel,
  validateEndOfTurn,
  validateUnit,
} from '../validation'

function LabelledSlider({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string
  label: string
  hint: string
  value: number
  onChange: (next: number) => void
}) {
  return (
    <div className="max-w-md space-y-1.5">
      <label
        id={`${id}-label`}
        htmlFor={id}
        className="block text-body-lg font-medium"
      >
        {label}
      </label>
      <div className="flex items-center gap-3">
        <Slider
          id={id}
          value={value}
          onChange={onChange}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          className="flex-1"
        />
        <output
          htmlFor={id}
          className="w-12 text-right font-mono text-body-lg tabular-nums"
        >
          {value.toFixed(2)}
        </output>
      </div>
      <p id={`${id}-hint`} className="text-meta text-muted">
        {hint}
      </p>
    </div>
  )
}

export function DecisionsArea() {
  const { prefs, keyStatus } = useLoadedPrefs()
  const t = prefs.thresholds
  const [respond, setRespond] = useState(t.respondConfidence)
  const [vad, setVad] = useState(t.vadSensitivity)
  const [endMs, setEndMs] = useState(String(t.endOfTurnMs))
  const [decisionProvider, setDecisionProvider] = useState<BrainProvider>(
    prefs.decision.provider,
  )
  const [decisionModel, setDecisionModel] = useState(prefs.decision.model)
  const [decisionBaseUrl, setDecisionBaseUrl] = useState(prefs.decision.baseUrl)
  const info = providerInfo(decisionProvider)
  const decisionKeyReady = !info.keyField || keyStatus?.[info.keyField] === true

  const endValue = endMs.trim() === '' ? Number.NaN : Number(endMs)
  const issues = collect([
    ['respond', validateUnit('La confianza para responder', respond)],
    ['vad', validateUnit('La sensibilidad de voz', vad)],
    ['end', validateEndOfTurn(endValue)],
    ['decisionModel', validateBrainModel(decisionModel)],
    [
      'decisionBaseUrl',
      info.endpoint === 'none'
        ? null
        : validateBrainEndpoint(decisionBaseUrl, info.endpoint === 'required'),
    ],
  ])
  const { save, state, shownIssues, dirty } = useAreaSave(issues, () => ({
    thresholds: {
      respondConfidence: respond,
      vadSensitivity: vad,
      endOfTurnMs: endValue,
    },
    decision: {
      provider: decisionProvider,
      model: decisionModel.trim(),
      baseUrl: info.endpoint === 'none' ? '' : decisionBaseUrl.trim(),
    },
  }))
  const endError = issues.find((i) => i.field === 'end')?.message ?? null
  const decisionModelError =
    issues.find((i) => i.field === 'decisionModel')?.message ?? null
  const decisionBaseUrlError =
    issues.find((i) => i.field === 'decisionBaseUrl')?.message ?? null

  return (
    <form
      className="w-full space-y-6"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      noValidate
    >
      <SectionTitle
        title="Decisiones"
        description="Cuándo el asistente escucha, espera y responde."
      />

      <LabelledSlider
        id="respond"
        label="Confianza para responder"
        hint="Más alto: responde solo cuando está muy seguro de que le hablas."
        value={respond}
        onChange={(v) => {
          setRespond(v)
          dirty()
        }}
      />
      <LabelledSlider
        id="vad"
        label="Sensibilidad de voz"
        hint="Más alto: detecta voz más baja, pero también más ruido."
        value={vad}
        onChange={(v) => {
          setVad(v)
          dirty()
        }}
      />
      <Field
        label="Silencio para cerrar tu turno (ms)"
        htmlFor="end-ms"
        hint="Entre 200 y 3000. Más alto: espera más antes de responder."
        error={endError}
      >
        <input
          id="end-ms"
          className={`${inputClass} font-mono`}
          value={endMs}
          onChange={(e) => {
            setEndMs(e.target.value)
            dirty()
          }}
          inputMode="numeric"
          aria-invalid={endError ? true : undefined}
          aria-describedby={endError ? 'end-ms-error' : 'end-ms-hint'}
        />
      </Field>

      <section className="space-y-3 border-t border-border pt-6">
        <div>
          <h3 className="text-h3 font-semibold">Modelo de decisión</h3>
          <p className="text-meta text-muted">
            Es el que decide notas internas y recuerdos a partir de la
            transcripción. Puede ser local o de cualquier API configurada; no
            tiene que ser el mismo que responde en la llamada.
          </p>
        </div>
        <Field label="Proveedor" htmlFor="decision-provider">
          <Select
            id="decision-provider"
            value={decisionProvider}
            onChange={(next) => {
              setDecisionProvider(next as BrainProvider)
              setDecisionModel('')
              setDecisionBaseUrl('')
              dirty()
            }}
            options={PROVIDERS.map((p) => ({
              value: p.id,
              label: p.label,
              hint: p.hint,
            }))}
          />
        </Field>
        {info.endpoint !== 'none' && (
          <Field
            label="Dirección del servidor"
            htmlFor="decision-base-url"
            hint={
              info.defaultEndpoint
                ? `Si la dejas vacía se usa ${info.defaultEndpoint}.`
                : 'Servidor compatible con la API de OpenAI.'
            }
            error={decisionBaseUrlError}
          >
            <input
              id="decision-base-url"
              className={inputClass}
              value={decisionBaseUrl}
              onChange={(e) => {
                setDecisionBaseUrl(e.target.value)
                dirty()
              }}
              placeholder={info.defaultEndpoint ?? 'https://'}
              inputMode="url"
              spellCheck={false}
              aria-invalid={decisionBaseUrlError ? true : undefined}
            />
          </Field>
        )}
        <Field
          label="Modelo"
          htmlFor="decision-model"
          hint={
            info.defaultModel
              ? `Si lo dejas vacío se usa ${info.defaultModel}.`
              : 'Nombre del modelo tal como lo publica el servidor.'
          }
          error={decisionModelError}
        >
          <input
            id="decision-model"
            className={`${inputClass} font-mono`}
            value={decisionModel}
            onChange={(e) => {
              setDecisionModel(e.target.value)
              dirty()
            }}
            placeholder={info.defaultModel ?? ''}
            spellCheck={false}
            aria-invalid={decisionModelError ? true : undefined}
          />
        </Field>
        {info.keyEnv && !decisionKeyReady && (
          <p className="text-meta text-muted">
            Falta la clave {info.keyEnv}. Hasta configurarla en Claves, las
            decisiones usan el modelo local.
          </p>
        )}
      </section>

      <SaveBar issues={shownIssues} state={state} onSave={() => void save()} />
    </form>
  )
}
