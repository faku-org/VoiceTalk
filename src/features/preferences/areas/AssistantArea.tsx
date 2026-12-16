import { useState, type ReactNode } from 'react'
import {
  Cloud,
  Cpu,
  CircleCheck,
  CircleX,
  HardDrive,
  Plug,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { BrandLogo } from '@/app/BrandLogo'
import { brandOf } from '@/app/brandMarks'
import { Button, Field, SectionTitle, SubTabs, inputClass } from '@/app/ui'
import { useLoadedPrefs, usePrefs } from '@/app/prefsContext'
import { gql } from '@/app/coreClient'
import {
  EFFORTS,
  PROVIDERS,
  STYLES,
  SYSTEM_PROMPT_MAX,
  providerInfo,
} from '@/app/brainPresets'
import type {
  ApiKeyId,
  BrainEffort,
  BrainProvider,
  BrainStyle,
  SttModel,
  TtsProvider,
  TtsVoices,
} from '@/app/prefsTypes'
import { Segmented } from '@/app/Segmented'
import { SaveBar } from '../SaveBar'
import { usePreferencesNav } from '../nav'
import { useAreaSave } from '../useAreaSave'
import {
  collect,
  validateBrainEndpoint,
  validateAgentProfile,
  validateBrainModel,
  validateLlmUrl,
  validateSystemPrompt,
  validateVoiceId,
} from '../validation'
import { AgentField, type AgentDraft } from './AgentField'
import { BrainTest } from './BrainTest'
import { VoiceField } from './VoiceField'
import { VocabularyField } from './VocabularyField'
import { fromDraft, toDraft, validateVocabulary } from './vocabularyDraft'

// Providers of another brand show that brand's own mark; ours (local, custom) keep a generic icon.
const PROVIDER_ICONS: Partial<Record<BrainProvider, LucideIcon>> = {
  local: HardDrive,
  llamacpp: HardDrive,
  vllm: HardDrive,
  lmstudio: HardDrive,
  opencode: Plug,
  custom: Plug,
}

const SET_KEY_MUTATION = `mutation ($id: ApiKeyId!, $value: String) {
  setApiKey(id: $id, value: $value) { id env source restart }
}`

/** Inline key for the active brain provider (same store as Claves; the value never comes back). */
function ProviderKeyField({
  id,
  label,
  configured,
}: {
  id: ApiKeyId
  label: string
  configured: boolean
}) {
  const { refresh } = usePrefs()
  const [value, setValue] = useState('')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  )
  const inputId = `brain-key-${id}`
  const save = () => {
    if (!value.trim()) return
    setState('saving')
    void gql(SET_KEY_MUTATION, { id, value })
      .then(async () => {
        setValue('')
        await refresh()
        setState('saved')
      })
      .catch(() => setState('error'))
  }
  return (
    <div className="max-w-md space-y-1.5">
      <label
        htmlFor={inputId}
        className="label-inset block text-body-lg font-medium"
      >
        Clave de {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          type="password"
          className={`${inputClass} min-w-0 flex-1`}
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setState('idle')
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            save()
          }}
          placeholder={
            configured
              ? 'Pega una clave nueva para reemplazarla'
              : 'Pega la clave (opcional)'
          }
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="button" variant="secondary" onClick={save}>
          Guardar clave
        </Button>
      </div>
      <p aria-live="polite" className="text-meta text-muted">
        {state === 'saving'
          ? 'Guardando…'
          : state === 'saved'
            ? 'Clave guardada.'
            : state === 'error'
              ? 'No se pudo guardar la clave.'
              : configured
                ? 'Clave configurada.'
                : 'Sin clave: se usa el modelo local si no hay una.'}
      </p>
    </div>
  )
}

const choiceClass = (active: boolean) =>
  `flex cursor-pointer flex-col gap-1 rounded-card border p-4 transition-colors duration-(--dur-fast) ${
    active
      ? 'border-accent bg-accent/10'
      : 'border-border bg-surface hover:bg-surface-2'
  }`

const STT_MODELS: ReadonlyArray<{
  id: SttModel
  label: string
  runsOn: string
  Icon: LucideIcon
  hint: string
}> = [
  {
    id: 'phonon',
    label: 'Phonon-2.5',
    runsOn: 'CPU · 156 MB · recomendado',
    Icon: Cpu,
    hint: 'Detecta el idioma y responde rápido.',
  },
  {
    id: 'canary',
    label: 'Canary 180M',
    runsOn: 'CPU',
    Icon: Cpu,
    hint: 'Fuerza español. Acierta más en palabras cortas.',
  },
  {
    id: 'fluid',
    label: 'Fluid Speech Pro',
    runsOn: 'GPU',
    Icon: Zap,
    hint: 'El modelo anterior.',
  },
]

type Tab = 'brain' | 'voice' | 'agent'

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'brain', label: 'Cerebro' },
  { id: 'voice', label: 'Voz' },
  { id: 'agent', label: 'Agente' },
]

/** One panel per tab. Hidden, not unmounted, so a field keeps what the user typed when they switch tabs. */
function Panel({
  tab,
  active,
  className = 'space-y-6',
  children,
}: {
  tab: Tab
  active: Tab
  className?: string
  children: ReactNode
}) {
  const shown = tab === active
  return (
    <div
      id={shown ? 'assistant-tabs-panel' : undefined}
      role="tabpanel"
      aria-labelledby={`assistant-tabs-${tab}`}
      hidden={!shown}
      className={className}
    >
      {children}
    </div>
  )
}

export function AssistantArea() {
  const { prefs, keyStatus } = useLoadedPrefs()
  const { go } = usePreferencesNav()
  const [tab, setTab] = useState<Tab>('brain')
  const [provider, setProvider] = useState<BrainProvider>(prefs.brain.provider)
  const [model, setModel] = useState(prefs.brain.model)
  const [baseUrl, setBaseUrl] = useState(prefs.brain.baseUrl)
  const [effort, setEffort] = useState<BrainEffort>(prefs.brain.effort)
  const [style, setStyle] = useState<BrainStyle>(prefs.brain.style)
  const [systemPrompt, setSystemPrompt] = useState(prefs.brain.systemPrompt)
  const [stt, setStt] = useState<SttModel>(prefs.stt)
  const [vocabulary, setVocabulary] = useState(() => toDraft(prefs.vocabulary))
  const [llmUrl, setLlmUrl] = useState(prefs.llmUrl)
  const [ttsProvider, setTtsProvider] = useState<TtsProvider>(
    prefs.tts.provider,
  )
  const [voices, setVoices] = useState<TtsVoices>(prefs.tts.voices)
  const [agent, setAgent] = useState<AgentDraft>(prefs.agent)

  const info = providerInfo(provider)
  const issues = collect([
    ['llmUrl', provider === 'local' ? validateLlmUrl(llmUrl) : null],
    [
      'baseUrl',
      info.endpoint === 'none'
        ? null
        : validateBrainEndpoint(baseUrl, info.endpoint === 'required'),
    ],
    ['model', validateBrainModel(model)],
    ['systemPrompt', validateSystemPrompt(systemPrompt, SYSTEM_PROMPT_MAX)],
    ['voiceId', validateVoiceId(voices[ttsProvider])],
    ['vocabulary', validateVocabulary(vocabulary)],
    ['agentUrl', validateLlmUrl(agent.url)],
    ['agentProfile', validateAgentProfile(agent.profile)],
    ['agentModel', validateBrainModel(agent.model)],
  ])
  const { save, state, shownIssues, dirty } = useAreaSave(issues, () => ({
    brain: {
      provider,
      model: model.trim(),
      // A stale endpoint would override the preset's own address in core.
      baseUrl: info.endpoint === 'none' ? '' : baseUrl.trim(),
      effort,
      style,
      systemPrompt,
    },
    agent: {
      enabled: agent.enabled,
      provider: agent.provider,
      url: agent.url.trim(),
      profile: agent.profile.trim(),
      model: agent.model.trim(),
    },
    stt,
    vocabulary: fromDraft(vocabulary),
    llmUrl: llmUrl.trim(),
    tts: {
      provider: ttsProvider,
      voices: {
        cartesia: voices.cartesia.trim(),
        xai: voices.xai.trim(),
        caramel: voices.caramel.trim(),
      },
    },
  }))
  const errorOf = (field: string) =>
    issues.find((i) => i.field === field)?.message ?? null
  const urlError = errorOf('llmUrl')
  const baseUrlError = errorOf('baseUrl')
  const modelError = errorOf('model')
  const promptError = errorOf('systemPrompt')
  const voiceError = errorOf('voiceId')
  const keyReady = (field: NonNullable<typeof info.keyField>) =>
    keyStatus?.[field] ?? false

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
        title="Asistente"
        description="Cerebro que responde, voz con la que habla y agente que actúa en tu PC."
      />

      <SubTabs
        items={TABS}
        value={tab}
        onChange={setTab}
        label="Partes del asistente"
        idPrefix="assistant-tabs"
      />

      <Panel tab="brain" active={tab}>
        <fieldset className="space-y-2">
          <legend className="label-inset text-body-lg font-medium">
            Cerebro
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {PROVIDERS.map((option) => {
              const active = provider === option.id
              const Icon = PROVIDER_ICONS[option.id]
              const brand = brandOf(option.id)
              const hasKey = option.keyField ? keyReady(option.keyField) : null
              return (
                <label key={option.id} className={choiceClass(active)}>
                  <span className="flex items-center gap-2 text-body-lg font-medium">
                    <input
                      type="radio"
                      name="brain-provider"
                      value={option.id}
                      checked={active}
                      onChange={() => {
                        setProvider(option.id)
                        // Model ids differ per provider: back to its default.
                        setModel('')
                        dirty()
                      }}
                      className="accent-(--accent)"
                    />
                    {brand ? (
                      <BrandLogo brand={brand} />
                    ) : (
                      Icon && (
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                      )
                    )}
                    {option.label}
                  </span>
                  <span className="text-meta text-muted">{option.hint}</span>
                  {option.keyField && (
                    <span
                      className={`flex items-center gap-1.5 text-meta ${
                        hasKey ? 'text-success' : 'text-muted'
                      }`}
                    >
                      {hasKey ? (
                        <CircleCheck className="size-3.5" aria-hidden="true" />
                      ) : (
                        <CircleX className="size-3.5" aria-hidden="true" />
                      )}
                      {hasKey
                        ? 'Clave configurada'
                        : option.keyRequired
                          ? 'Falta la clave'
                          : 'Sin clave (opcional)'}
                    </span>
                  )}
                  {option.id === 'local' && (
                    <span className="flex items-center gap-1.5 text-meta text-muted">
                      <Cloud
                        className="size-3.5 shrink-0 opacity-40"
                        aria-hidden="true"
                      />
                      Sin conexión a internet
                    </span>
                  )}
                </label>
              )
            })}
          </div>
          {info.keyRequired && !keyReady(info.keyField!) && (
            <p className="text-meta text-muted">
              Falta la clave {info.keyEnv}: sin ella las llamadas usan el modelo
              local.{' '}
              <button
                type="button"
                onClick={() => go('keys')}
                className="font-medium text-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
              >
                Ver en Claves
              </button>
            </p>
          )}
          {info.keyField && (
            <ProviderKeyField
              key={info.keyField}
              id={info.keyField}
              label={info.label}
              configured={keyReady(info.keyField)}
            />
          )}
        </fieldset>

        {info.endpoint !== 'none' && (
          <Field
            label="Dirección del servidor"
            htmlFor="brain-base-url"
            hint={
              info.defaultEndpoint
                ? `Si la dejas vacía se usa ${info.defaultEndpoint}.`
                : 'Servidor compatible con la API de OpenAI, por ejemplo http://127.0.0.1:1234.'
            }
            error={baseUrlError}
          >
            <input
              id="brain-base-url"
              className={inputClass}
              value={baseUrl}
              onChange={(e) => {
                setBaseUrl(e.target.value)
                dirty()
              }}
              placeholder={info.defaultEndpoint ?? 'https://'}
              aria-invalid={baseUrlError ? true : undefined}
              aria-describedby={
                baseUrlError ? 'brain-base-url-error' : 'brain-base-url-hint'
              }
              inputMode="url"
              spellCheck={false}
            />
          </Field>
        )}

        <Field
          label="Modelo"
          htmlFor="brain-model"
          hint={
            info.defaultModel
              ? `Si lo dejas vacío se usa ${info.defaultModel}.`
              : provider === 'local'
                ? 'Opcional. El servidor local usa el modelo que tiene cargado.'
                : 'Nombre del modelo tal como lo publica el servidor.'
          }
          error={modelError}
        >
          <input
            id="brain-model"
            className={`${inputClass} font-mono`}
            value={model}
            onChange={(e) => {
              setModel(e.target.value)
              dirty()
            }}
            placeholder={info.defaultModel ?? ''}
            aria-invalid={modelError ? true : undefined}
            aria-describedby={
              modelError ? 'brain-model-error' : 'brain-model-hint'
            }
            spellCheck={false}
          />
        </Field>

        <fieldset className="space-y-2">
          <legend className="label-inset text-body-lg font-medium">
            Esfuerzo de pensamiento
          </legend>
          <Segmented
            label="Esfuerzo de pensamiento"
            items={EFFORTS}
            value={effort}
            onChange={(next) => {
              setEffort(next)
              dirty()
            }}
          />
          <p className="text-meta text-muted">
            Más esfuerzo mejora el razonamiento, pero la respuesta tarda más. En
            una llamada conviene Sin pensar. Si el modelo no admite
            razonamiento, el ajuste no tiene efecto.
          </p>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="label-inset text-body-lg font-medium">
            Estilo
          </legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {STYLES.map((option) => {
              const active = style === option.id
              return (
                <label key={option.id} className={choiceClass(active)}>
                  <span className="flex items-center gap-2 text-body-lg font-medium">
                    <input
                      type="radio"
                      name="brain-style"
                      value={option.id}
                      checked={active}
                      onChange={() => {
                        setStyle(option.id)
                        dirty()
                      }}
                      className="accent-(--accent)"
                    />
                    {option.label}
                  </span>
                  <span className="text-meta text-muted">{option.hint}</span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <Field
          label="Instrucciones propias"
          htmlFor="brain-system-prompt"
          wide
          hint="Se suman al estilo en cada respuesta. Por ejemplo: cómo quieres que te trate."
          error={promptError}
        >
          <textarea
            id="brain-system-prompt"
            className={`${inputClass} h-32 resize-y py-2`}
            value={systemPrompt}
            onChange={(e) => {
              setSystemPrompt(e.target.value)
              dirty()
            }}
            maxLength={SYSTEM_PROMPT_MAX + 200}
            aria-invalid={promptError ? true : undefined}
            aria-describedby={
              promptError
                ? 'brain-system-prompt-error'
                : 'brain-system-prompt-hint'
            }
          />
          <p className="text-right text-meta text-muted">
            {systemPrompt.length} / {SYSTEM_PROMPT_MAX}
          </p>
        </Field>

        <BrainTest
          llmUrl={llmUrl.trim()}
          brain={{
            provider,
            model: model.trim(),
            baseUrl: info.endpoint === 'none' ? '' : baseUrl.trim(),
            effort,
            style,
            systemPrompt,
          }}
          disabled={
            urlError !== null ||
            baseUrlError !== null ||
            modelError !== null ||
            promptError !== null
          }
          onPickStyle={(next) => {
            setStyle(next)
            dirty()
          }}
        />

        {provider === 'local' && (
          <Field
            label="Dirección del modelo local"
            htmlFor="llm-url"
            hint="Servidor compatible con la API de OpenAI, por ejemplo llama.cpp."
            error={urlError}
          >
            <input
              id="llm-url"
              className={inputClass}
              value={llmUrl}
              onChange={(e) => {
                setLlmUrl(e.target.value)
                dirty()
              }}
              aria-invalid={urlError ? true : undefined}
              aria-describedby={urlError ? 'llm-url-error' : 'llm-url-hint'}
              inputMode="url"
              spellCheck={false}
            />
          </Field>
        )}
      </Panel>

      <Panel tab="voice" active={tab}>
        <fieldset className="space-y-2">
          <legend className="label-inset text-body-lg font-medium">
            Reconocimiento de voz
          </legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {STT_MODELS.map((option) => {
              const active = stt === option.id
              return (
                <label key={option.id} className={choiceClass(active)}>
                  <span className="flex items-center gap-2 text-body-lg font-medium">
                    <input
                      type="radio"
                      name="stt"
                      value={option.id}
                      checked={active}
                      onChange={() => {
                        setStt(option.id)
                        dirty()
                      }}
                      className="accent-(--accent)"
                    />
                    {option.label}
                  </span>
                  <span className="flex items-center gap-1.5 text-meta text-muted">
                    <option.Icon
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    {option.runsOn}
                  </span>
                  <span className="text-meta text-muted">{option.hint}</span>
                </label>
              )
            })}
          </div>
          <p className="text-meta text-muted">
            El cambio se aplica en unos segundos: el modelo se carga en segundo
            plano y la llamada en curso no se corta.
          </p>
        </fieldset>

        <VocabularyField
          rows={vocabulary}
          error={errorOf('vocabulary')}
          onChange={(rows) => {
            setVocabulary(rows)
            dirty()
          }}
        />

        <VoiceField
          provider={ttsProvider}
          voices={voices}
          error={voiceError}
          keyStatus={keyStatus}
          onProvider={(next) => {
            setTtsProvider(next)
            dirty()
          }}
          onVoice={(id, voiceId) => {
            setVoices((prev) => ({ ...prev, [id]: voiceId }))
            dirty()
          }}
        />
      </Panel>

      <Panel tab="agent" active={tab}>
        <AgentField
          draft={agent}
          savedKey={prefs.agent}
          errors={{
            url: errorOf('agentUrl'),
            profile: errorOf('agentProfile'),
            model: errorOf('agentModel'),
          }}
          onChange={(next) => {
            setAgent((prev) => ({ ...prev, ...next }))
            dirty()
          }}
        />
      </Panel>

      <SaveBar issues={shownIssues} state={state} onSave={() => void save()} />
    </form>
  )
}
