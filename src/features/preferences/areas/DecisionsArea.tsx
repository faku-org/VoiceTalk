import { useState } from 'react'
import { Field, SectionTitle, inputClass } from '@/app/ui'
import { Slider } from '@/app/Slider'
import { useLoadedPrefs } from '@/app/prefsContext'
import { SaveBar } from '../SaveBar'
import { useAreaSave } from '../useAreaSave'
import { collect, validateEndOfTurn, validateUnit } from '../validation'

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
  const { prefs } = useLoadedPrefs()
  const t = prefs.thresholds
  const [respond, setRespond] = useState(t.respondConfidence)
  const [vad, setVad] = useState(t.vadSensitivity)
  const [endMs, setEndMs] = useState(String(t.endOfTurnMs))

  const endValue = endMs.trim() === '' ? Number.NaN : Number(endMs)
  const issues = collect([
    ['respond', validateUnit('La confianza para responder', respond)],
    ['vad', validateUnit('La sensibilidad de voz', vad)],
    ['end', validateEndOfTurn(endValue)],
  ])
  const { save, state, shownIssues, dirty } = useAreaSave(issues, () => ({
    thresholds: {
      respondConfidence: respond,
      vadSensitivity: vad,
      endOfTurnMs: endValue,
    },
  }))
  const endError = issues.find((i) => i.field === 'end')?.message ?? null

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

      <SaveBar issues={shownIssues} state={state} onSave={() => void save()} />
    </form>
  )
}
