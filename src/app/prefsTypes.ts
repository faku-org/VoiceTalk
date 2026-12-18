export type BrainProvider =
  | 'local'
  | 'ollama'
  | 'claude'
  | 'openai'
  | 'xai'
  | 'opencode'
  | 'llamacpp'
  | 'vllm'
  | 'lmstudio'
  | 'custom'
export type BrainEffort = 'off' | 'low' | 'medium' | 'high'
export type BrainStyle = 'tranquilo' | 'conciso' | 'detallado'
export interface Brain {
  provider: BrainProvider
  /** Empty = the preset's default model. */
  model: string
  /** Empty = the preset's default endpoint. */
  baseUrl: string
  effort: BrainEffort
  style: BrainStyle
  systemPrompt: string
}
/** Model that turns transcript windows into notes/recall; separate from the voice brain. */
export interface DecisionModel {
  provider: BrainProvider
  /** Empty = the preset's default model. */
  model: string
  /** Empty = the preset's default endpoint. */
  baseUrl: string
}
export type SttModel = 'phonon' | 'canary' | 'fluid'
export type TtsProvider = 'cartesia' | 'xai' | 'caramel'
export type TtsVoices = Record<TtsProvider, string>
export type { ThemePreference } from '@/lib/theme'
import type { ThemePreference } from '@/lib/theme'

export interface Thresholds {
  respondConfidence: number
  vadSensitivity: number
  endOfTurnMs: number
}

/** What to do when a call of a platform is detected (ADR 0016). A platform without an entry means `ask`. */
export type DetectRule = 'ask' | 'always' | 'never'
export interface DetectRuleEntry {
  platform: string
  rule: DetectRule
}
export interface DetectPreference {
  enabled: boolean
  rules: DetectRuleEntry[]
}

export type AgentProvider = 'local' | 'openrouter'

/** Hermes Agent: Ether's hands (ADR 0017). Its model is separate from the voice brain. */
export interface AgentPreference {
  enabled: boolean
  /** `openrouter` sends screenshots and requests to OpenRouter; `local` stays on this PC. */
  provider: AgentProvider
  /** Hermes API server of the profile (loopback). */
  url: string
  /** Hermes profile; never `default`. */
  profile: string
  /** OpenRouter model id (needs image input and tools). Empty = the profile's own model. */
  model: string
}

/** Reachability only: the API key never leaves core. */
export interface AgentStatus {
  enabled: boolean
  hasKey: boolean
  online: boolean
  reason: string | null
}

/** `journal` only transcribes: nobody answers (ADR 0018). */
export type CallMode = 'call' | 'journal'

/** A word the speech recognition should write right, and how it tends to mishear it. */
export interface VocabularyTerm {
  term: string
  misheard: string[]
}

export interface Preferences {
  brain: Brain
  decision: DecisionModel
  agent: AgentPreference
  /** Speech recognition model; the voice service swaps it in the background. */
  stt: SttModel
  /** The user's own vocabulary (names, jargon), applied by the voice service. */
  vocabulary: VocabularyTerm[]
  llmUrl: string
  /** Voice provider and the voice chosen for each one (ADR 0013). */
  tts: { provider: TtsProvider; voices: TtsVoices }
  thresholds: Thresholds
  folders: string[]
  location: { manual: string; ipGeolocation: boolean }
  /** Call capture (ADR 0009): off by default; `consentAck` = the notice was confirmed. `nativeMic` (ADR 0014): call mic captured in Rust with echo cancellation. */
  capture: {
    enabled: boolean
    consentAck: boolean
    /** Call detection (ADR 0016): ask to take notes when a call starts in another app. */
    detect: DetectPreference
    nativeMic: boolean
  }
  theme: ThemePreference
  /** Mode the call screen starts in: the last one used (ADR 0018). */
  callMode: CallMode
  onboarding: { version: number; completedAt: string } | null
}

/** Same shape, every field optional (nested objects too). */
export interface PreferencesPatch {
  brain?: Partial<Brain>
  decision?: Partial<DecisionModel>
  agent?: Partial<AgentPreference>
  stt?: SttModel
  vocabulary?: VocabularyTerm[]
  llmUrl?: string
  tts?: { provider?: TtsProvider; voices?: Partial<TtsVoices> }
  thresholds?: Partial<Thresholds>
  folders?: string[]
  location?: Partial<Preferences['location']>
  capture?: {
    enabled?: boolean
    consentAck?: boolean
    /** `rules` replaces the whole list. */
    detect?: Partial<DetectPreference>
    nativeMic?: boolean
  }
  theme?: ThemePreference
  callMode?: CallMode
  onboarding?: { version: number; completedAt: string } | null
}

export interface KeyStatus {
  cartesia: boolean
  anthropic: boolean
  openai: boolean
  xai: boolean
  opencode: boolean
  /** Optional key of the custom endpoint. */
  custom: boolean
  discord: boolean
}

export type ApiKeyId =
  | 'anthropic'
  | 'openai'
  | 'xai'
  | 'opencode'
  | 'custom'
  | 'cartesia'
  | 'openrouter'
  | 'discord'

/** `stored`: saved from the app. `system`: only in the environment core started with. */
export type ApiKeySource = 'stored' | 'system' | 'none'

/** Which keys exist and where they come from. Values never reach the webview. */
export interface ApiKeyRow {
  id: ApiKeyId
  /** Name of the environment variable, never its value. */
  env: string
  source: ApiKeySource
  /** Changes reach the feature only after the app restarts. */
  restart: boolean
}

export interface TtsProviderInfo {
  id: TtsProvider
  name: string
  /** Name of the environment variable, never its value. */
  keyEnv: string
  configured: boolean
  defaultVoice: string
  voices: Array<{ id: string; name: string; hint: string }>
}

export interface ModelStatus {
  id: 'stt' | 'lfm'
  name: string
  repo: string
  present: boolean
  install: 'automatic' | 'manual'
  command: string | null
  downloading: boolean
  downloadError: string | null
}

export const PREFS_FIELDS = `
  brain { provider model baseUrl effort style systemPrompt }
  decision { provider model baseUrl }
  agent { enabled provider url profile model }
  stt vocabulary { term misheard } llmUrl folders theme callMode
  tts { provider voices { cartesia xai caramel } }
  thresholds { respondConfidence vadSensitivity endOfTurnMs }
  location { manual ipGeolocation }
  capture { enabled consentAck detect { enabled rules { platform rule } } nativeMic }
  onboarding { version completedAt }
`
