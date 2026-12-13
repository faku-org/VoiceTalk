import { useEffect, useState } from 'react'

/** Loader grace period: a wait shorter than this never shows a loader (it would only flash). */
export const LOADER_DELAY_MS = 300

/** `true` only after `on` has been true for `delay` ms; goes back to false at once. */
export function useDelayedFlag(on: boolean, delay = LOADER_DELAY_MS): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!on) return
    const id = setTimeout(() => setLate(true), delay)
    return () => {
      clearTimeout(id)
      setLate(false)
    }
  }, [on, delay])
  return on && late
}
