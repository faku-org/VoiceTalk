import { useEffect, useRef } from 'react'
import { useLocalStore } from '@/lib/localStore'
import { bindingsStore, shortcutFor, type ShortcutId } from '@/lib/shortcuts'

/** One keydown listener for the whole window. `handle` always sees the latest state. */
export function useGlobalShortcuts(handle: (id: ShortcutId) => void): void {
  const bindings = useLocalStore(bindingsStore)
  const latest = useRef(handle)
  useEffect(() => {
    latest.current = handle
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing) return
      const id = shortcutFor(bindings, e)
      if (!id) return
      e.preventDefault()
      latest.current(id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bindings])
}
