import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  CircleAlert,
  CircleCheck,
  CircleX,
  Eye,
  LoaderCircle,
  ShieldCheck,
  EyeOff,
  FileUp,
  Monitor,
  Trash2,
} from 'lucide-react'
import { Button, SectionTitle, inputClass } from '@/app/ui'
import { gql } from '@/app/coreClient'
import { useLoadedPrefs } from '@/app/prefsContext'
import type {
  ApiKeyId,
  ApiKeyRow,
  ApiKeySource,
  BrainProvider,
  TtsProvider,
} from '@/app/prefsTypes'
import { BrandLogo } from '@/app/BrandLogo'
import { brandOf } from '@/app/brandMarks'
import { pickFile } from '../filePicker'
import { useKeyCheck, type KeyCheckState } from '../useKeyCheck'

const KEYS_QUERY = `{ apiKeys { id env source restart } }`
const SET_MUTATION = `mutation ($id: ApiKeyId!, $value: String) {
  setApiKey(id: $id, value: $value) { id env source restart }
}`
const IMPORT_MUTATION = `mutation ($source: ApiKeyImportSource!, $path: String) {
  importApiKeys(source: $source, path: $path) { imported found }
}`

interface KeyInfo {
  label: string
  /** What the key unlocks, in the user's words. */
  uses: string
  /** Brain provider this key makes available. */
  brain?: BrainProvider
  /** Voice provider this key makes available. */
  voice?: TtsProvider
  /** False when the key belongs to the user's own server, which core cannot reach. */
  checkable: boolean
}

const KEY_INFO: Record<ApiKeyId, KeyInfo> = {
  anthropic: {
    label: 'Anthropic (Claude)',
    uses: 'Cerebro',
    brain: 'claude',
    checkable: true,
  },
  openai: {
    label: 'OpenAI',
    uses: 'Cerebro',
    brain: 'openai',
    checkable: true,
  },
  xai: {
    label: 'xAI (Grok)',
    uses: 'Cerebro y voz',
    brain: 'xai',
    voice: 'xai',
    checkable: true,
  },
  opencode: {
    label: 'OpenCode Zen',
    uses: 'Cerebro',
    brain: 'opencode',
    checkable: true,
  },
  custom: {
    label: 'API personalizada',
    uses: 'Cerebro · opcional',
    brain: 'custom',
    checkable: false,
  },
  cartesia: {
    label: 'Cartesia',
    uses: 'Voz',
    voice: 'cartesia',
    checkable: true,
  },
  openrouter: { label: 'OpenRouter', uses: 'Agente', checkable: true },
  discord: {
    label: 'Discord (token del bot)',
    uses: 'Bot de Discord',
    checkable: true,
  },
}

const GROUPS: ReadonlyArray<{
  title: string
  hint: string
  ids: ReadonlyArray<ApiKeyId>
}> = [
  {
    title: 'Cerebro y voz',
    hint: 'Con quién conversa Ether y con qué voz habla.',
    ids: ['anthropic', 'openai', 'xai', 'opencode', 'custom', 'cartesia'],
  },
  {
    title: 'Agente',
    hint: 'El modelo que actúa en tu PC.',
    ids: ['openrouter'],
  },
  {
    title: 'Integraciones',
    hint: 'Servicios que se suman a la llamada.',
    ids: ['discord'],
  },
]

const SOURCE_TEXT: Record<ApiKeySource, string> = {
  stored: 'Guardada aquí',
  system: 'Del sistema',
  none: 'Falta',
}

function SourceChip({ source }: { source: ApiKeySource }) {
  const Icon =
    source === 'stored' ? CircleCheck : source === 'system' ? Monitor : CircleX
  const tone = source === 'none' ? 'text-muted' : 'text-success'
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-meta font-medium ${tone}`}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {SOURCE_TEXT[source]}
    </span>
  )
}

const CHECK_TONE = {
  valid: 'text-success',
  invalid: 'text-danger',
  unreachable: 'text-muted',
  unsupported: 'text-muted',
} as const

/** What the provider said about the key: icon + word, never colour alone. Polite live region. */
function CheckLine({ state }: { state: KeyCheckState }) {
  let body: React.ReactNode = null
  if (state.kind === 'checking') {
    body = (
      <span className="inline-flex items-center gap-1.5 text-muted">
        <LoaderCircle className="size-4" aria-hidden="true" />
        Comprobando con el proveedor…
      </span>
    )
  } else if (state.kind === 'done') {
    const Icon =
      state.verdict === 'valid'
        ? CircleCheck
        : state.verdict === 'invalid'
          ? CircleX
          : CircleAlert
    body = (
      <span
        className={`inline-flex items-center gap-1.5 ${CHECK_TONE[state.verdict]}`}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        {state.message}
      </span>
    )
  }
  return (
    <p aria-live="polite" className="min-h-5 text-meta">
      {body}
    </p>
  )
}

function KeyCard({
  row,
  busy,
  brainActive,
  voiceActive,
  onSave,
  onRemove,
  onUseBrain,
  onUseVoice,
}: {
  row: ApiKeyRow
  busy: boolean
  brainActive: boolean
  voiceActive: boolean
  onSave: (value: string) => Promise<boolean>
  onRemove: () => void
  onUseBrain: () => void
  onUseVoice: () => void
}) {
  const info = KEY_INFO[row.id]
  const [value, setValue] = useState('')
  const [shown, setShown] = useState(false)
  const inputId = `key-${row.id}`
  const empty = value.trim() === ''
  const check = useKeyCheck(row.id, value)
  const ready = row.source !== 'none'

  return (
    <li className="space-y-3 rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h4 className="flex items-center gap-2 font-sans text-body-lg font-medium">
            {brandOf(row.id) && <BrandLogo brand={brandOf(row.id)!} />}
            {info.label}
          </h4>
          <p className="text-meta text-muted">
            {info.uses} · <span className="font-mono">{row.env}</span>
          </p>
        </div>
        <SourceChip source={row.source} />
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (empty) return
          void onSave(value).then((ok) => {
            if (ok) {
              setValue('')
              setShown(false)
            }
          })
        }}
        noValidate
      >
        <label htmlFor={inputId} className="sr-only">
          Clave de {info.label}
        </label>
        <div className="relative min-w-56 flex-1">
          <input
            id={inputId}
            type={shown ? 'text' : 'password'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={
              row.source === 'stored'
                ? 'Pega una clave nueva para reemplazarla'
                : 'Pega la clave'
            }
            autoComplete="off"
            spellCheck={false}
            className={`${inputClass} pr-10 font-mono`}
          />
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-label={shown ? 'Ocultar la clave' : 'Mostrar la clave'}
            aria-pressed={shown}
            className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
          >
            {shown ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
        <Button type="submit" variant="primary" aria-busy={busy}>
          <Check className="size-4" aria-hidden="true" />
          Guardar
        </Button>
        {ready && empty && info.checkable && (
          <Button
            onClick={() => void check.checkSaved()}
            aria-busy={check.state.kind === 'checking'}
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
            Comprobar
          </Button>
        )}
        {row.source === 'stored' && (
          <Button onClick={onRemove} aria-busy={busy}>
            <Trash2 className="size-4" aria-hidden="true" />
            Quitar
          </Button>
        )}
      </form>

      <CheckLine state={check.state} />

      {(info.brain || info.voice) && (
        <div className="flex flex-wrap items-center gap-2">
          {info.brain &&
            (brainActive ? (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent/10 px-3 text-meta font-medium text-accent">
                <Check className="size-3.5" aria-hidden="true" />
                Cerebro activo
              </span>
            ) : (
              <Button
                className="h-8 px-3 text-meta"
                onClick={onUseBrain}
                disabled={!ready && row.id !== 'custom'}
              >
                Usar como cerebro
              </Button>
            ))}
          {info.voice &&
            (voiceActive ? (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent/10 px-3 text-meta font-medium text-accent">
                <Check className="size-3.5" aria-hidden="true" />
                Voz activa
              </span>
            ) : (
              <Button
                className="h-8 px-3 text-meta"
                onClick={onUseVoice}
                disabled={!ready}
              >
                Usar como voz
              </Button>
            ))}
        </div>
      )}

      {row.restart && ready && (
        <p className="text-meta text-muted">
          Se aplica al reiniciar la aplicación.
        </p>
      )}
    </li>
  )
}

/**
 * Every key in one place, plus the choice of brain and voice provider. Keys are saved in core (never in the
 * preferences) and the window only ever learns whether each one exists. Applies at once: no save button.
 */
export function KeysArea() {
  const { prefs, update, refresh } = useLoadedPrefs()
  const [rows, setRows] = useState<ApiKeyRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [path, setPath] = useState('')
  const [manual, setManual] = useState(false)

  useEffect(() => {
    let live = true
    gql<{ apiKeys: ApiKeyRow[] }>(KEYS_QUERY)
      .then((data) => live && setRows(data.apiKeys))
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      live = false
    }
  }, [])

  const run = useCallback(
    async (job: () => Promise<string | null>): Promise<boolean> => {
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        const message = await job()
        if (message) setNotice(message)
        // The brain and voice cards read `keyStatus` from here.
        await refresh()
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        return false
      } finally {
        setBusy(false)
      }
    },
    [refresh],
  )

  const saveKey = (id: ApiKeyId, value: string | null) =>
    run(async () => {
      const data = await gql<{ setApiKey: ApiKeyRow[] }>(SET_MUTATION, {
        id,
        value,
      })
      setRows(data.setApiKey)
      return value ? 'Clave guardada.' : 'Clave quitada.'
    })

  const importKeys = (source: 'env' | 'file', filePath?: string) =>
    run(async () => {
      const data = await gql<{
        importApiKeys: { imported: ApiKeyId[]; found: number }
      }>(IMPORT_MUTATION, { source, path: filePath ?? null })
      const list = await gql<{ apiKeys: ApiKeyRow[] }>(KEYS_QUERY)
      setRows(list.apiKeys)
      const { imported, found } = data.importApiKeys
      if (found === 0)
        return source === 'env'
          ? 'El sistema no tiene ninguna clave conocida.'
          : 'El archivo no tiene ninguna clave conocida.'
      if (imported.length === 0) return 'Esas claves ya estaban guardadas.'
      const names = imported.map((id) => KEY_INFO[id].label).join(', ')
      return `Se importó: ${names}.`
    })

  const importFile = async () => {
    const picked = await pickFile('Archivo .env con tus claves')
    if (picked) {
      await importKeys('file', picked)
      return
    }
    // No native dialog (plain browser) or cancelled: offer the path field.
    setManual(true)
  }

  const switchBrain = (provider: BrainProvider) =>
    run(async () => {
      const failure = await update({ brain: { provider, model: '' } })
      if (failure) throw new Error(failure)
      return 'Cerebro cambiado.'
    })
  const switchVoice = (provider: TtsProvider) =>
    run(async () => {
      const failure = await update({ tts: { provider } })
      if (failure) throw new Error(failure)
      return 'Voz cambiada.'
    })

  const byId = new Map(rows?.map((r) => [r.id, r]))

  return (
    <div className="w-full space-y-8">
      <SectionTitle
        title="Claves"
        description="Todas las claves en un solo lugar. Se guardan en este equipo, fuera de las preferencias, y esta ventana nunca vuelve a mostrarlas."
      />

      <section
        aria-labelledby="keys-import"
        className="space-y-3 rounded-card border border-border bg-surface p-4"
      >
        <div>
          <h3 id="keys-import" className="text-h3 font-semibold">
            Importar
          </h3>
          <p className="text-meta text-muted">
            Trae varias claves de una vez desde un archivo .env o desde las
            variables del sistema. Lo que importes se guarda aquí y reemplaza lo
            anterior.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void importFile()} aria-busy={busy}>
            <FileUp className="size-4" aria-hidden="true" />
            Desde un archivo…
          </Button>
          <Button onClick={() => void importKeys('env')} aria-busy={busy}>
            <Monitor className="size-4" aria-hidden="true" />
            Desde el sistema
          </Button>
        </div>
        {manual && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (path.trim()) void importKeys('file', path.trim())
            }}
            noValidate
          >
            <label htmlFor="keys-import-path" className="sr-only">
              Ruta del archivo .env
            </label>
            <input
              id="keys-import-path"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="C:\ruta\a\.env"
              spellCheck={false}
              className={`${inputClass} min-w-56 flex-1 font-mono`}
            />
            <Button type="submit" variant="primary" aria-busy={busy}>
              Importar
            </Button>
          </form>
        )}
        <p aria-live="polite" className="min-h-5 text-body-lg">
          {notice && (
            <span className="inline-flex items-center gap-1.5 text-success">
              <Check className="size-4" aria-hidden="true" />
              {notice}
            </span>
          )}
          {error && (
            <span className="inline-flex items-center gap-1.5 text-danger">
              <CircleAlert className="size-4" aria-hidden="true" />
              {error}
            </span>
          )}
        </p>
      </section>

      {rows === null && !error && (
        <p className="text-body text-muted">Cargando claves…</p>
      )}

      {rows &&
        GROUPS.map((group) => (
          <section
            key={group.title}
            aria-labelledby={`keys-${group.title}`}
            className="space-y-3"
          >
            <div className="label-inset">
              <h3 id={`keys-${group.title}`} className="text-h3 font-semibold">
                {group.title}
              </h3>
              <p className="text-meta text-muted">{group.hint}</p>
            </div>
            <ul className="grid gap-3 xl:grid-cols-2">
              {group.ids.map((id) => {
                const row = byId.get(id)
                if (!row) return null
                const info = KEY_INFO[id]
                return (
                  <KeyCard
                    key={id}
                    row={row}
                    busy={busy}
                    brainActive={
                      info.brain !== undefined &&
                      prefs.brain.provider === info.brain
                    }
                    voiceActive={
                      info.voice !== undefined &&
                      prefs.tts.provider === info.voice
                    }
                    onSave={(value) => saveKey(id, value)}
                    onRemove={() => void saveKey(id, null)}
                    onUseBrain={() =>
                      info.brain && void switchBrain(info.brain)
                    }
                    onUseVoice={() =>
                      info.voice && void switchVoice(info.voice)
                    }
                  />
                )
              })}
            </ul>
          </section>
        ))}
    </div>
  )
}
