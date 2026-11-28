import { useSyncExternalStore } from 'react'

/**
 * A small value kept in the webview's storage: UI conveniences of this installation (sidebar, shortcuts,
 * accent color). Anything the call or core needs lives in core preferences instead. Storage can be blocked,
 * so every access is guarded and the store keeps working in memory.
 */
export interface LocalStore<T> {
  get(): T
  set(next: T): void
  subscribe(listener: () => void): () => void
}

export function createLocalStore<T>(
  key: string,
  fallback: T,
  /** Returns the value when `raw` is valid, else null (the fallback applies). */
  parse: (raw: unknown) => T | null,
): LocalStore<T> {
  const listeners = new Set<() => void>()
  let current: T | undefined

  function read(): T {
    try {
      const text = localStorage.getItem(key)
      if (text !== null) {
        const parsed = parse(JSON.parse(text))
        if (parsed !== null) return parsed
      }
    } catch {
      // Blocked storage or broken JSON: the fallback applies.
    }
    return fallback
  }

  return {
    get() {
      current ??= read()
      return current
    },
    set(next) {
      current = next
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // Kept in memory for this session.
      }
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useLocalStore<T>(store: LocalStore<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}
