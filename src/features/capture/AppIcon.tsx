import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { AppWindow } from 'lucide-react'

// One lookup per app, not per poll: the list refreshes every few seconds and the icon of an exe does not change.
const cache = new Map<string, Promise<string | null>>()

function lookup(name: string, pid: number): Promise<string | null> {
  let hit = cache.get(name)
  if (!hit) {
    hit = invoke<unknown>('capture_app_icon', { pid })
      .then((v) =>
        typeof v === 'string' && v.startsWith('data:image/png;base64,')
          ? v
          : null,
      )
      .catch(() => null)
    cache.set(name, hit)
    // A miss may be a process that was not ready: let the next lookup try again.
    void hit.then((v) => {
      if (v === null) cache.delete(name)
    })
  }
  return hit
}

/** The icon Windows shows for the app. Falls back to a generic window while loading or when it cannot be read. */
export function AppIcon({ name, pid }: { name: string; pid: number }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void lookup(name, pid).then((v) => live && setSrc(v))
    return () => {
      live = false
    }
  }, [name, pid])

  return src ? (
    <img
      src={src}
      alt=""
      width={24}
      height={24}
      className="size-6 shrink-0 object-contain"
    />
  ) : (
    <AppWindow className="size-6 shrink-0 text-muted" aria-hidden="true" />
  )
}
