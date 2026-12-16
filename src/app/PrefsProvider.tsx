import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { applyTheme, watchSystemTheme } from '@/lib/theme'
import { gql } from './coreClient'
import { sleep } from './sleep'
import { PrefsContext, type LoadState, type PrefsApi } from './prefsContext'
import {
  PREFS_FIELDS,
  type KeyStatus,
  type ModelStatus,
  type Preferences,
  type PreferencesPatch,
} from './prefsTypes'

const LOAD_QUERY = `{ preferences { ${PREFS_FIELDS} } keyStatus { cartesia anthropic openai xai opencode custom discord } }`
const MODELS_QUERY = `{ models { id name repo present install command downloading downloadError } }`
const UPDATE_MUTATION = `mutation ($input: PreferencesInput!) { updatePreferences(input: $input) { ${PREFS_FIELDS} } }`

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function mergeLocal(base: Preferences, patch: PreferencesPatch): Preferences {
  return {
    ...base,
    ...stripUndefined(patch),
    brain: { ...base.brain, ...stripUndefined(patch.brain) },
    decision: { ...base.decision, ...stripUndefined(patch.decision) },
    agent: { ...base.agent, ...stripUndefined(patch.agent) },
    thresholds: { ...base.thresholds, ...stripUndefined(patch.thresholds) },
    location: { ...base.location, ...stripUndefined(patch.location) },
    capture: {
      ...base.capture,
      ...stripUndefined({ ...patch.capture, detect: undefined }),
      detect: {
        ...base.capture.detect,
        ...stripUndefined(patch.capture?.detect),
      },
    },
    tts: {
      ...base.tts,
      ...stripUndefined(patch.tts),
      voices: { ...base.tts.voices, ...stripUndefined(patch.tts?.voices) },
    },
  } as Preferences
}

function stripUndefined<T extends object>(value: T | undefined): Partial<T> {
  if (!value) return {}
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LoadState>('loading')
  const [error, setError] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  // Last committed prefs, for rolling back a failed update without a side effect inside the setState updater.
  const prefsRef = useRef<Preferences | null>(null)
  useEffect(() => {
    prefsRef.current = prefs
  }, [prefs])
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null)
  const [models, setModels] = useState<ModelStatus[]>([])

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const data = await gql<{
        preferences: Preferences
        keyStatus: KeyStatus
      }>(LOAD_QUERY)
      setPrefs(data.preferences)
      setKeyStatus(data.keyStatus)
      setError(null)
      setState('ready')
      return true
    } catch (err) {
      setError(messageOf(err))
      setState((s) => (s === 'ready' ? s : 'error'))
      return false
    }
  }, [])

  const refreshModels = useCallback(async () => {
    try {
      const data = await gql<{ models: ModelStatus[] }>(MODELS_QUERY)
      setModels(data.models)
    } catch {
      // Status only; the screen shows whatever was last known.
    }
  }, [])

  // Core may still be starting: retry until it answers.
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      while (!controller.signal.aborted) {
        if (await refresh()) return
        await sleep(1000, controller.signal)
      }
    })()
    return () => controller.abort()
  }, [refresh])

  // Theme: core is the source of truth; localStorage is a pre-paint cache.
  const theme = prefs?.theme
  useEffect(() => {
    if (!theme) return
    applyTheme(theme)
    if (theme !== 'system') return
    return watchSystemTheme(() => applyTheme('system'))
  }, [theme])

  const update = useCallback(
    async (patch: PreferencesPatch): Promise<string | null> => {
      const previous = prefsRef.current
      setPrefs((current) => (current ? mergeLocal(current, patch) : current))
      try {
        const data = await gql<{ updatePreferences: Preferences }>(
          UPDATE_MUTATION,
          { input: patch },
        )
        setPrefs(data.updatePreferences)
        return null
      } catch (err) {
        setPrefs(previous)
        return messageOf(err)
      }
    },
    [],
  )

  const value = useMemo<PrefsApi>(
    () => ({
      state,
      error,
      prefs,
      keyStatus,
      models,
      update,
      refresh,
      refreshModels,
    }),
    [state, error, prefs, keyStatus, models, update, refresh, refreshModels],
  )

  return <PrefsContext value={value}>{children}</PrefsContext>
}
