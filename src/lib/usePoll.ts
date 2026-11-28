import { useEffect, useEffectEvent } from 'react'
import { sleep } from '@/app/sleep'

/**
 * Calls `fn` now and every `interval` ms until it returns `true` (done), `maxTries` is reached, or the component
 * unmounts / `enabled` turns false. Cleanup aborts the controller: the pending wait ends and no further call starts.
 * `fn` may throw; a failed try counts and the poll goes on. `onGiveUp` runs when `maxTries` is exhausted.
 */
export function usePoll(
  fn: (signal: AbortSignal) => Promise<boolean>,
  {
    interval,
    maxTries,
    enabled = true,
    onGiveUp,
  }: {
    interval: number
    maxTries: number
    enabled?: boolean
    onGiveUp?: () => void
  },
): void {
  const run = useEffectEvent(fn)
  const giveUp = useEffectEvent(() => onGiveUp?.())
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    void (async () => {
      for (let tries = 0; tries < maxTries && !signal.aborted; tries++) {
        try {
          if (await run(signal)) return
        } catch {
          // Source busy: try again.
        }
        if (signal.aborted) return
        // oxlint-disable-next-line react-doctor/async-await-in-loop
        await sleep(interval, signal)
      }
      if (!signal.aborted) giveUp()
    })()
    return () => controller.abort()
  }, [enabled, interval, maxTries])
}
