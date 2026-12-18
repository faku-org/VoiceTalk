import { GraphQLError } from 'graphql'
import { getAgentService, type AgentStatus } from '../agent/service.ts'
import { listProfiles, type ProfileList } from '../agent/profile.ts'
import {
  probeBrain,
  type ProbeOptions,
  type ProbeResult,
} from '../llm/probe.ts'
import {
  EFFORTS,
  KEY_ENV,
  PROVIDERS,
  STYLES,
  type BrainPrefs,
} from '../llm/presets.ts'
import {
  DETECT_RULES,
  STT_MODELS,
  type DetectRule,
  type Preferences,
} from './schema.ts'
import {
  downloadModelById,
  modelStatuses,
  startModelDownload,
  type ModelDownloadState,
  type ModelStatus,
} from './models.ts'
import { PreferencesError, getPrefsStore } from './store.ts'
import { discordAvailable, loadDiscordConfig } from '../discord/config.ts'
import {
  TTS_CATALOG,
  TTS_PROVIDERS,
  type TtsProviderId,
} from '../tts/catalog.ts'
import { synthesizePreview } from '../tts/preview.ts'
import { createTtsProvider, ttsKeysFromEnv } from '../tts/registry.ts'

/** Test seam for the voice preview: the environment it reads keys from and the adapter factory. */
export const ttsPreviewHooks: {
  env: () => Record<string, string | undefined>
  make: typeof createTtsProvider | undefined
} = { env: () => process.env, make: undefined }

/** Test seam for the brain test: the provider factory (the real one talks to a model). */
export const brainProbeHooks: { make: ProbeOptions['make'] } = {
  make: undefined,
}

const PROBE_PROMPT_MAX = 400
const PROBE_PROMPT =
  'Preséntate en una frase y dime qué puedes hacer por mí hoy.'

// Registered from graphql/schema.ts with one call, so the shared schema file
// only gains an import and a line. The builder generic is erased on purpose:
// other phases extend the same builder with their own object types.
// oxlint-disable-next-line typescript/no-explicit-any
type AnyBuilder = PothosSchemaTypes.SchemaBuilder<any>

export function registerPrefs(builder: AnyBuilder): void {
  const BrainProvider = builder.enumType('BrainProvider', {
    values: PROVIDERS,
  })
  const ThinkingEffort = builder.enumType('ThinkingEffort', {
    values: EFFORTS,
  })
  const BrainStyle = builder.enumType('BrainStyle', { values: STYLES })
  const SttModel = builder.enumType('SttModel', { values: STT_MODELS })
  const TtsProvider = builder.enumType('TtsProvider', {
    values: TTS_PROVIDERS,
  })
  const Theme = builder.enumType('ThemePreference', {
    values: ['system', 'light', 'dark'] as const,
  })

  const CallModePref = builder.enumType('CallModePreference', {
    values: ['call', 'journal'] as const,
  })

  const Brain = builder
    .objectRef<Preferences['brain']>('BrainPreference')
    .implement({
      fields: (t) => ({
        provider: t.field({
          type: BrainProvider,
          resolve: (b: Preferences['brain']) => b.provider,
        }),
        model: t.exposeString('model'),
        baseUrl: t.exposeString('baseUrl'),
        effort: t.field({
          type: ThinkingEffort,
          resolve: (b: Preferences['brain']) => b.effort,
        }),
        style: t.field({
          type: BrainStyle,
          resolve: (b: Preferences['brain']) => b.style,
        }),
        systemPrompt: t.exposeString('systemPrompt'),
      }),
    })
  const Decision = builder
    .objectRef<Preferences['decision']>('DecisionPreference')
    .implement({
      fields: (t) => ({
        provider: t.field({
          type: BrainProvider,
          resolve: (d: Preferences['decision']) => d.provider,
        }),
        model: t.exposeString('model'),
        baseUrl: t.exposeString('baseUrl'),
      }),
    })
  const Agent = builder
    .objectRef<Preferences['agent']>('AgentPreference')
    .implement({
      fields: (t) => ({
        enabled: t.exposeBoolean('enabled'),
        provider: t.exposeString('provider'),
        url: t.exposeString('url'),
        profile: t.exposeString('profile'),
        model: t.exposeString('model'),
      }),
    })
  // Reachability only: the API key never leaves core.
  const AgentStatusRef = builder
    .objectRef<AgentStatus>('AgentStatus')
    .implement({
      fields: (t) => ({
        enabled: t.exposeBoolean('enabled'),
        hasKey: t.exposeBoolean('hasKey'),
        online: t.exposeBoolean('online'),
        reason: t.exposeString('reason', { nullable: true }),
      }),
    })
  const AgentProfilesRef = builder
    .objectRef<ProfileList>('AgentProfiles')
    .implement({
      fields: (t) => ({
        names: t.exposeStringList('names'),
        available: t.exposeBoolean('available'),
        reason: t.exposeString('reason', { nullable: true }),
      }),
    })
  const Thresholds = builder
    .objectRef<Preferences['thresholds']>('DecisionThresholds')
    .implement({
      fields: (t) => ({
        respondConfidence: t.exposeFloat('respondConfidence'),
        vadSensitivity: t.exposeFloat('vadSensitivity'),
        endOfTurnMs: t.exposeInt('endOfTurnMs'),
      }),
    })
  const Location = builder
    .objectRef<Preferences['location']>('LocationPreference')
    .implement({
      fields: (t) => ({
        manual: t.exposeString('manual'),
        ipGeolocation: t.exposeBoolean('ipGeolocation'),
      }),
    })
  const DetectRuleEnum = builder.enumType('DetectRule', {
    values: DETECT_RULES,
  })
  // Rules travel as a list: GraphQL has no map type, and the platform keys are an open set.
  const DetectRuleEntry = builder
    .objectRef<{ platform: string; rule: DetectRule }>('DetectRuleEntry')
    .implement({
      fields: (t) => ({
        platform: t.exposeString('platform'),
        rule: t.field({
          type: DetectRuleEnum,
          resolve: (e: { rule: DetectRule }) => e.rule,
        }),
      }),
    })
  const Detect = builder
    .objectRef<Preferences['capture']['detect']>('CaptureDetectPreference')
    .implement({
      fields: (t) => ({
        enabled: t.exposeBoolean('enabled'),
        rules: t.field({
          type: [DetectRuleEntry],
          resolve: (d: Preferences['capture']['detect']) =>
            Object.entries(d.rules).map(([platform, rule]) => ({
              platform,
              rule: rule as DetectRule,
            })),
        }),
      }),
    })
  const Capture = builder
    .objectRef<Preferences['capture']>('CapturePreference')
    .implement({
      fields: (t) => ({
        enabled: t.exposeBoolean('enabled'),
        consentAck: t.exposeBoolean('consentAck'),
        detect: t.field({
          type: Detect,
          resolve: (c: Preferences['capture']) => c.detect,
        }),
        nativeMic: t.exposeBoolean('nativeMic'),
      }),
    })
  const TtsVoices = builder
    .objectRef<Preferences['tts']['voices']>('TtsVoicePreferences')
    .implement({
      fields: (t) => ({
        cartesia: t.exposeString('cartesia'),
        xai: t.exposeString('xai'),
        caramel: t.exposeString('caramel'),
      }),
    })
  const TtsPref = builder
    .objectRef<Preferences['tts']>('TtsPreference')
    .implement({
      fields: (t) => ({
        provider: t.field({
          type: TtsProvider,
          resolve: (p: Preferences['tts']) => p.provider,
        }),
        voices: t.field({
          type: TtsVoices,
          resolve: (p: Preferences['tts']) => p.voices,
        }),
      }),
    })
  const Onboarding = builder
    .objectRef<NonNullable<Preferences['onboarding']>>('OnboardingRecord')
    .implement({
      fields: (t) => ({
        version: t.exposeInt('version'),
        completedAt: t.exposeString('completedAt'),
      }),
    })
  const VocabularyTermRef = builder
    .objectRef<Preferences['vocabulary'][number]>('VocabularyTerm')
    .implement({
      fields: (t) => ({
        term: t.exposeString('term'),
        misheard: t.exposeStringList('misheard'),
      }),
    })
  const Prefs = builder.objectRef<Preferences>('Preferences').implement({
    fields: (t) => ({
      brain: t.field({ type: Brain, resolve: (p: Preferences) => p.brain }),
      agent: t.field({ type: Agent, resolve: (p: Preferences) => p.agent }),
      llmUrl: t.exposeString('llmUrl'),
      decision: t.field({
        type: Decision,
        resolve: (p: Preferences) => p.decision,
      }),
      tts: t.field({ type: TtsPref, resolve: (p: Preferences) => p.tts }),
      stt: t.field({ type: SttModel, resolve: (p: Preferences) => p.stt }),
      vocabulary: t.field({
        type: [VocabularyTermRef],
        resolve: (p: Preferences) => p.vocabulary,
      }),
      thresholds: t.field({
        type: Thresholds,
        resolve: (p: Preferences) => p.thresholds,
      }),
      folders: t.exposeStringList('folders'),
      location: t.field({
        type: Location,
        resolve: (p: Preferences) => p.location,
      }),
      capture: t.field({
        type: Capture,
        resolve: (p: Preferences) => p.capture,
      }),
      theme: t.field({ type: Theme, resolve: (p: Preferences) => p.theme }),
      callMode: t.field({
        type: CallModePref,
        resolve: (p: Preferences) => p.callMode,
      }),
      onboarding: t.field({
        type: Onboarding,
        nullable: true,
        resolve: (p: Preferences) => p.onboarding,
      }),
    }),
  })

  // Only booleans: key values never reach GraphQL, let alone the webview.
  const KeyStatus = builder
    .objectRef<{
      cartesia: boolean
      anthropic: boolean
      openai: boolean
      xai: boolean
      opencode: boolean
      custom: boolean
      discord: boolean
    }>('KeyStatus')
    .implement({
      fields: (t) => ({
        cartesia: t.exposeBoolean('cartesia'),
        anthropic: t.exposeBoolean('anthropic'),
        openai: t.exposeBoolean('openai'),
        xai: t.exposeBoolean('xai'),
        opencode: t.exposeBoolean('opencode'),
        // Optional key of the custom endpoint.
        custom: t.exposeBoolean('custom'),
        // Bot token set and VT_DISCORD not off.
        discord: t.exposeBoolean('discord'),
      }),
    })

  const Model = builder.objectRef<ModelStatus>('ModelStatus').implement({
    fields: (t) => ({
      id: t.exposeString('id'),
      name: t.exposeString('name'),
      repo: t.exposeString('repo'),
      present: t.exposeBoolean('present'),
      install: t.exposeString('install'),
      command: t.exposeString('command', { nullable: true }),
      downloading: t.exposeBoolean('downloading'),
      downloadError: t.exposeString('downloadError', { nullable: true }),
    }),
  })
  const ModelDownload = builder
    .objectRef<ModelDownloadState>('ModelDownload')
    .implement({
      fields: (t) => ({
        downloading: t.exposeBoolean('downloading'),
        error: t.exposeString('error', { nullable: true }),
      }),
    })

  interface TtsProviderRow {
    id: TtsProviderId
    name: string
    keyEnv: string
    configured: boolean
    defaultVoice: string
    voices: { id: string; name: string; hint: string }[]
  }
  const TtsVoiceRow = builder
    .objectRef<{ id: string; name: string; hint: string }>('TtsVoice')
    .implement({
      fields: (t) => ({
        id: t.exposeString('id'),
        name: t.exposeString('name'),
        hint: t.exposeString('hint'),
      }),
    })
  const TtsProviderRowRef = builder
    .objectRef<TtsProviderRow>('TtsProviderInfo')
    .implement({
      fields: (t) => ({
        id: t.field({
          type: TtsProvider,
          resolve: (p: TtsProviderRow) => p.id,
        }),
        name: t.exposeString('name'),
        // Name of the variable, never its value.
        keyEnv: t.exposeString('keyEnv'),
        configured: t.exposeBoolean('configured'),
        defaultVoice: t.exposeString('defaultVoice'),
        voices: t.field({
          type: [TtsVoiceRow],
          resolve: (p: TtsProviderRow) => p.voices,
        }),
      }),
    })
  const VoicePreview = builder
    .objectRef<{ sampleRate: number; pcm: string }>('VoicePreview')
    .implement({
      fields: (t) => ({
        sampleRate: t.exposeInt('sampleRate'),
        // pcm_s16le mono, base64. Played in the webview with Web Audio (the CSP blocks data: media).
        pcm: t.exposeString('pcm'),
      }),
    })

  const BrainProbe = builder.objectRef<ProbeResult>('BrainProbe').implement({
    fields: (t) => ({
      ok: t.exposeBoolean('ok'),
      ms: t.exposeInt('ms'),
      text: t.exposeString('text'),
      error: t.exposeString('error', { nullable: true }),
      provider: t.exposeString('provider'),
      model: t.exposeString('model', { nullable: true }),
    }),
  })

  const BrainInput = builder.inputType('BrainPreferenceInput', {
    fields: (t) => ({
      provider: t.field({ type: BrainProvider }),
      model: t.string(),
      baseUrl: t.string(),
      effort: t.field({ type: ThinkingEffort }),
      style: t.field({ type: BrainStyle }),
      systemPrompt: t.string(),
    }),
  })
  const DecisionInput = builder.inputType('DecisionPreferenceInput', {
    fields: (t) => ({
      provider: t.field({ type: BrainProvider }),
      model: t.string(),
      baseUrl: t.string(),
    }),
  })
  const AgentInput = builder.inputType('AgentPreferenceInput', {
    fields: (t) => ({
      enabled: t.boolean(),
      provider: t.string(),
      url: t.string(),
      profile: t.string(),
      model: t.string(),
    }),
  })
  const ThresholdsInput = builder.inputType('DecisionThresholdsInput', {
    fields: (t) => ({
      respondConfidence: t.float(),
      vadSensitivity: t.float(),
      endOfTurnMs: t.int(),
    }),
  })
  const LocationInput = builder.inputType('LocationPreferenceInput', {
    fields: (t) => ({
      manual: t.string(),
      ipGeolocation: t.boolean(),
    }),
  })
  const DetectRuleInput = builder.inputType('DetectRuleEntryInput', {
    fields: (t) => ({
      platform: t.string({ required: true }),
      rule: t.field({ type: DetectRuleEnum, required: true }),
    }),
  })
  const DetectInput = builder.inputType('CaptureDetectPreferenceInput', {
    fields: (t) => ({
      enabled: t.boolean(),
      rules: t.field({ type: [DetectRuleInput] }),
    }),
  })
  const CaptureInput = builder.inputType('CapturePreferenceInput', {
    fields: (t) => ({
      enabled: t.boolean(),
      consentAck: t.boolean(),
      detect: t.field({ type: DetectInput }),
      nativeMic: t.boolean(),
    }),
  })
  const TtsVoicesInput = builder.inputType('TtsVoicePreferencesInput', {
    fields: (t) => ({
      cartesia: t.string(),
      xai: t.string(),
      caramel: t.string(),
    }),
  })
  const TtsInput = builder.inputType('TtsPreferenceInput', {
    fields: (t) => ({
      provider: t.field({ type: TtsProvider }),
      voices: t.field({ type: TtsVoicesInput }),
    }),
  })
  const OnboardingInput = builder.inputType('OnboardingRecordInput', {
    fields: (t) => ({
      version: t.int({ required: true }),
      completedAt: t.string({ required: true }),
    }),
  })
  const VocabularyTermInput = builder.inputType('VocabularyTermInput', {
    fields: (t) => ({
      term: t.string({ required: true }),
      misheard: t.stringList({ required: true }),
    }),
  })
  const PreferencesInput = builder.inputType('PreferencesInput', {
    fields: (t) => ({
      brain: t.field({ type: BrainInput }),
      decision: t.field({ type: DecisionInput }),
      agent: t.field({ type: AgentInput }),
      llmUrl: t.string(),
      tts: t.field({ type: TtsInput }),
      stt: t.field({ type: SttModel }),
      vocabulary: t.field({ type: [VocabularyTermInput] }),
      thresholds: t.field({ type: ThresholdsInput }),
      folders: t.stringList(),
      location: t.field({ type: LocationInput }),
      capture: t.field({ type: CaptureInput }),
      theme: t.field({ type: Theme }),
      callMode: t.field({ type: CallModePref }),
      onboarding: t.field({ type: OnboardingInput }),
    }),
  })

  builder.queryFields((t) => ({
    preferences: t.field({
      type: Prefs,
      resolve: () => getPrefsStore().get(),
    }),
    agentStatus: t.field({
      type: AgentStatusRef,
      resolve: () => getAgentService().status(),
    }),
    agentProfiles: t.field({
      type: AgentProfilesRef,
      resolve: () => listProfiles(),
    }),
    models: t.field({
      type: [Model],
      resolve: () => modelStatuses(undefined, getPrefsStore().get().stt),
    }),
    keyStatus: t.field({
      type: KeyStatus,
      resolve: () => ({
        cartesia: Boolean(process.env.CARTESIA_API_KEY?.trim()),
        anthropic: Boolean(process.env[KEY_ENV.anthropic]?.trim()),
        openai: Boolean(process.env[KEY_ENV.openai]?.trim()),
        xai: Boolean(process.env[KEY_ENV.xai]?.trim()),
        opencode: Boolean(process.env[KEY_ENV.opencode]?.trim()),
        custom: Boolean(process.env[KEY_ENV.custom]?.trim()),
        discord: discordAvailable(loadDiscordConfig()),
      }),
    }),
    ttsProviders: t.field({
      type: [TtsProviderRowRef],
      resolve: (): TtsProviderRow[] => {
        const keys = ttsKeysFromEnv(ttsPreviewHooks.env())
        return TTS_PROVIDERS.map((id) => {
          const info = TTS_CATALOG[id]
          return {
            id,
            name: info.name,
            keyEnv: info.keyEnv,
            // Local providers (no keyEnv) are ready without a key.
            configured: Boolean(keys[id]) || !info.keyEnv,
            defaultVoice: info.defaultVoice,
            voices: [...info.voices],
          }
        })
      },
    }),
  }))

  builder.mutationFields((t) => ({
    updatePreferences: t.field({
      type: Prefs,
      args: { input: t.arg({ type: PreferencesInput, required: true }) },
      resolve: (_root: unknown, { input }: { input: unknown }) => {
        try {
          // GraphQL gives `null` for explicit nulls; drop them so only sent
          // fields are patched (`onboarding: null` is not a way to reset).
          return getPrefsStore().update(rulesToRecord(stripNulls(input)))
        } catch (err) {
          if (err instanceof PreferencesError) {
            throw new GraphQLError(err.message, {
              extensions: { code: 'INVALID_PREFERENCES' },
            })
          }
          throw err
        }
      },
    }),
    downloadModel: t.field({
      type: ModelDownload,
      args: { id: t.arg.string({ required: true }) },
      resolve: (_root: unknown, args: { id: string }) => {
        const state = downloadModelById(args.id, getPrefsStore().get().stt)
        if (!state) throw new GraphQLError('Modelo desconocido.')
        return state
      },
    }),
    downloadHuggingFaceModel: t.field({
      type: ModelDownload,
      args: {
        repo: t.arg.string({ required: true }),
        file: t.arg.string(),
      },
      resolve: (_root: unknown, args: { repo: string; file?: string | null }) =>
        startModelDownload({
          id: `hf:${args.repo.trim()}`,
          repo: args.repo.trim(),
          file: args.file?.trim() || null,
        }),
    }),
    // Tries what is on screen (not what is saved): fields left out fall back to the saved brain.
    testBrain: t.field({
      type: BrainProbe,
      args: {
        brain: t.arg({ type: BrainInput, required: true }),
        prompt: t.arg.string(),
        persona: t.arg.boolean(),
        llmUrl: t.arg.string(),
      },
      resolve: (
        _root: unknown,
        args: {
          brain: unknown
          prompt?: string | null
          persona?: boolean | null
          llmUrl?: string | null
        },
      ) => {
        const prefs = getPrefsStore().get()
        const brain = {
          ...prefs.brain,
          ...(stripNulls(args.brain) as Partial<BrainPrefs>),
        }
        return probeBrain({
          brain,
          llmUrl: args.llmUrl?.trim() || prefs.llmUrl,
          prompt: (args.prompt?.trim() || PROBE_PROMPT).slice(
            0,
            PROBE_PROMPT_MAX,
          ),
          persona: args.persona ?? true,
          make: brainProbeHooks.make,
        })
      },
    }),
    previewVoice: t.field({
      type: VoicePreview,
      args: {
        provider: t.arg({ type: TtsProvider, required: true }),
        voiceId: t.arg.string(),
      },
      resolve: async (
        _root: unknown,
        args: { provider: TtsProviderId; voiceId?: string | null },
      ) => {
        const result = await synthesizePreview({
          keys: ttsKeysFromEnv(ttsPreviewHooks.env()),
          provider: args.provider,
          voiceId: args.voiceId ?? undefined,
          make: ttsPreviewHooks.make,
        })
        if (!result.ok) {
          throw new GraphQLError(result.message, {
            extensions: {
              code: `VOICE_PREVIEW_${result.reason.toUpperCase().replace('-', '_')}`,
            },
          })
        }
        return {
          sampleRate: result.sampleRate,
          pcm: Buffer.from(result.pcm).toString('base64'),
        }
      },
    }),
  }))
}

/** `capture.detect.rules` arrives as `[{platform, rule}]`; the store keeps a record. */
function rulesToRecord(input: unknown): unknown {
  const detect = (input as { capture?: { detect?: { rules?: unknown } } })
    ?.capture?.detect
  if (!detect || !Array.isArray(detect.rules)) return input
  detect.rules = Object.fromEntries(
    (detect.rules as Array<{ platform: string; rule: string }>).map((e) => [
      e.platform,
      e.rule,
    ]),
  )
  return input
}

function stripNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => [k, stripNulls(v)]),
  )
}
