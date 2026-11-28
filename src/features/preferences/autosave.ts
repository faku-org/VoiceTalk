/** Quiet time after the last change before an area saves itself. */
export const AUTOSAVE_DELAY_MS = 900

export interface Timers {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * Debounced saver keyed by a snapshot of what would be saved. Changing the snapshot restarts the wait; a snapshot
 * equal to the last saved one never saves (undoing an edit cancels the pending save). `flush` saves at once, for
 * leaving the screen. Pure: the clock is injectable so the behaviour is testable without waiting.
 */
export function createAutosaver(opts: {
  /** Snapshot the area was in when it opened: nothing to save until it differs. */
  initial: string
  save: () => void | Promise<void>
  delay?: number
  timers?: Timers
}) {
  const delay = opts.delay ?? AUTOSAVE_DELAY_MS
  const timers = opts.timers ?? realTimers
  let last = opts.initial
  let pending: { handle: unknown; snapshot: string } | null = null

  const cancel = () => {
    if (!pending) return
    timers.clear(pending.handle)
    pending = null
  }

  const fire = (snapshot: string) => {
    pending = null
    last = snapshot
    void opts.save()
  }

  return {
    schedule(snapshot: string) {
      cancel()
      if (snapshot === last) return
      pending = { snapshot, handle: timers.set(() => fire(snapshot), delay) }
    },
    cancel,
    /** Records that `snapshot` was saved by other means (the Save button). */
    markSaved(snapshot: string) {
      cancel()
      last = snapshot
    },
    /** Saves now when something is waiting. */
    flush() {
      if (pending) {
        const { snapshot } = pending
        cancel()
        fire(snapshot)
      }
    },
    get waiting() {
      return pending !== null
    },
  }
}

export type Autosaver = ReturnType<typeof createAutosaver>
