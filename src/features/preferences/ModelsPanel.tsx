import { useEffect, useState } from 'react'
import {
  Check,
  CircleCheck,
  Copy,
  Download,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react'
import { Button, inputClass } from '@/app/ui'
import { gql } from '@/app/coreClient'
import { usePrefs } from '@/app/prefsContext'
import type { ModelStatus } from '@/app/prefsTypes'
import { useSidecarStatus } from '@/app/useSidecarStatus'
import type { SidecarInfo } from '@/lib/sidecar'

const POLL_MS = 4000
const DOWNLOAD_MUTATION = `mutation ($id: String!) {
  downloadModel(id: $id) { downloading error }
}`
const HF_DOWNLOAD_MUTATION = `mutation ($repo: String!, $file: String) {
  downloadHuggingFaceModel(repo: $repo, file: $file) { downloading error }
}`

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard can be blocked; the command stays selectable.
    }
  }
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-control bg-surface-2 px-3 py-2 font-mono text-meta select-all">
        {command}
      </code>
      <Button
        variant="ghost"
        className="h-9 px-2"
        onClick={() => void copy()}
        aria-label="Copiar comando"
      >
        {copied ? (
          <Check className="size-4 text-success" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
      </Button>
    </div>
  )
}

function SttDetail({ voice }: { voice: SidecarInfo | null }) {
  if (voice?.state === 'healthy') {
    return (
      <p className="text-body text-success">Cargado en el servicio de voz.</p>
    )
  }
  if (voice?.state === 'down') {
    return (
      <p className="text-body text-danger">
        El servicio de voz no responde{voice.detail ? `: ${voice.detail}` : '.'}
      </p>
    )
  }
  return (
    <p className="flex items-center gap-1.5 text-body text-muted">
      <LoaderCircle
        className="size-4 motion-safe:animate-spin"
        aria-hidden="true"
      />
      El servicio de voz lo descarga y lo carga al iniciar. La primera vez puede
      tardar varios minutos.
    </p>
  )
}

function ModelRow({
  model,
  voice,
  onDownload,
  busy,
}: {
  model: ModelStatus
  voice: SidecarInfo | null
  onDownload: (id: string) => void
  busy: boolean
}) {
  const loadedInSidecar = model.id === 'stt' && voice?.state === 'healthy'
  const ready = model.present || loadedInSidecar || model.downloading
  return (
    <li className="space-y-2 py-4">
      <div className="flex items-start gap-3">
        {ready ? (
          <CircleCheck
            className="mt-0.5 size-5 shrink-0 text-success"
            aria-hidden="true"
          />
        ) : (
          <TriangleAlert
            className="mt-0.5 size-5 shrink-0 text-warning"
            aria-hidden="true"
          />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-body-lg font-medium">{model.name}</h3>
          <p className="truncate font-mono text-meta text-muted">
            {model.repo}
          </p>
        </div>
        <span
          className={`text-body-lg font-medium ${ready ? 'text-success' : 'text-warning'}`}
        >
          {model.downloading ? 'Descargando…' : ready ? 'Disponible' : 'Falta'}
        </span>
      </div>
      {!ready && model.id === 'stt' && <SttDetail voice={voice} />}
      {!ready && (
        <div className="space-y-2">
          <p className="text-body text-muted">
            No se encontró en la caché de Hugging Face. Podés descargarlo ahora
            desde acá:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => onDownload(model.id)}
              disabled={model.downloading || busy}
              aria-busy={model.downloading}
            >
              {model.downloading ? (
                <LoaderCircle
                  className="size-4 motion-safe:animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Download className="size-4" aria-hidden="true" />
              )}
              {model.downloading ? 'Descargando…' : 'Descargar'}
            </Button>
            {model.command && <CopyCommand command={model.command} />}
          </div>
          {model.downloadError && (
            <p role="alert" className="text-meta text-danger">
              {model.downloadError}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

/** Download any Hugging Face repo (and optional file) into the local HF cache, for a local LLM or STT. */
function HuggingFacePicker({ onDone }: { onDone: () => void }) {
  const [repo, setRepo] = useState('')
  const [file, setFile] = useState('')
  const [state, setState] = useState<'idle' | 'working' | 'sent' | 'error'>(
    'idle',
  )
  const [message, setMessage] = useState<string | null>(null)
  return (
    <form
      className="space-y-3 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!repo.trim()) return
        setState('working')
        setMessage(null)
        void gql<{
          downloadHuggingFaceModel: {
            downloading: boolean
            error: string | null
          }
        }>(HF_DOWNLOAD_MUTATION, {
          repo: repo.trim(),
          file: file.trim() || null,
        })
          .then((data) => {
            if (data.downloadHuggingFaceModel.error) {
              setState('error')
              setMessage(data.downloadHuggingFaceModel.error)
              return
            }
            setState('sent')
            setMessage('Descarga iniciada en segundo plano.')
            onDone()
          })
          .catch(() => {
            setState('error')
            setMessage('No se pudo iniciar la descarga.')
          })
      }}
      noValidate
    >
      <div>
        <h3 className="text-body-lg font-medium">
          Elegir modelo de Hugging Face
        </h3>
        <p className="text-meta text-muted">
          Pegá el repositorio (por ejemplo LiquidAI/LFM3-1.7B-GGUF) y, si
          querés, un archivo puntual. Se descarga a la caché local de Hugging
          Face.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="hf-repo" className="sr-only">
          Repositorio de Hugging Face
        </label>
        <input
          id="hf-repo"
          className={`${inputClass} min-w-56 flex-1`}
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="organizacion/modelo"
          spellCheck={false}
        />
        <label htmlFor="hf-file" className="sr-only">
          Archivo opcional
        </label>
        <input
          id="hf-file"
          className={`${inputClass} min-w-44 flex-1`}
          value={file}
          onChange={(e) => setFile(e.target.value)}
          placeholder="archivo.gguf (opcional)"
          spellCheck={false}
        />
        <Button
          type="submit"
          variant="secondary"
          aria-busy={state === 'working'}
        >
          <Download className="size-4" aria-hidden="true" />
          Descargar
        </Button>
      </div>
      {message && (
        <p
          aria-live="polite"
          className={`text-meta ${state === 'error' ? 'text-danger' : 'text-muted'}`}
        >
          {message}
        </p>
      )}
    </form>
  )
}

/** Presence of the STT model and the LFM GGUF; refreshes while mounted. */
export function ModelsPanel() {
  const { models, refreshModels } = usePrefs()
  const { status } = useSidecarStatus()
  const [busy, setBusy] = useState(false)

  const download = (id: string) => {
    setBusy(true)
    void gql(DOWNLOAD_MUTATION, { id })
      .then(() => refreshModels())
      .finally(() => setBusy(false))
  }

  useEffect(() => {
    void refreshModels()
    const id = window.setInterval(() => void refreshModels(), POLL_MS)
    return () => window.clearInterval(id)
  }, [refreshModels])

  if (models.length === 0) {
    return <p className="text-body-lg text-muted">Comprobando modelos…</p>
  }
  return (
    <div>
      <ul className="divide-y divide-border">
        {models.map((model) => (
          <ModelRow
            key={model.id}
            model={model}
            voice={status?.voice ?? null}
            onDownload={download}
            busy={busy}
          />
        ))}
      </ul>
      <HuggingFacePicker onDone={() => void refreshModels()} />
    </div>
  )
}
