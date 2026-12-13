import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { LoaderCircle, RotateCw } from 'lucide-react'
import { Button, SectionTitle } from '@/app/ui'
import { ServiceStatus } from '@/app/ServiceStatus'
import { ModelsPanel } from '../ModelsPanel'

type Target = 'voice' | 'core' | 'all'

const TARGETS: ReadonlyArray<{ id: Target; label: string }> = [
  { id: 'voice', label: 'Reiniciar voz' },
  { id: 'core', label: 'Reiniciar núcleo' },
  { id: 'all', label: 'Reiniciar todo' },
]

/** Restarts a local process on the same port: the list above shows it coming back. */
function RestartBar() {
  const [busy, setBusy] = useState<Target | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function restart(target: Target): Promise<void> {
    setBusy(target)
    setError(null)
    try {
      await invoke('sidecar_restart', { target })
    } catch (err) {
      setError(
        typeof err === 'string' && err
          ? `No se pudo reiniciar: ${err}`
          : 'No se pudo reiniciar el servicio.',
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {TARGETS.map((t) => (
          <Button
            key={t.id}
            onClick={() => void restart(t.id)}
            disabled={busy !== null}
            aria-busy={busy === t.id}
          >
            {busy === t.id ? (
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
            ) : (
              <RotateCw className="size-4" aria-hidden="true" />
            )}
            {t.label}
          </Button>
        ))}
      </div>
      <p className="text-meta text-muted">
        Útil si la voz queda sin responder. Una llamada en curso se corta.
      </p>
      {error && (
        <p role="alert" className="text-meta text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export function ServicesArea() {
  return (
    <div className="w-full space-y-8">
      <section className="space-y-2">
        <SectionTitle
          title="Servicios"
          description="Estado de los procesos locales que acompañan a la aplicación."
        />
        <ServiceStatus />
        <RestartBar />
      </section>
      <section className="space-y-2">
        <h3 className="text-h3 font-semibold">Modelos</h3>
        <ModelsPanel />
      </section>
    </div>
  )
}
