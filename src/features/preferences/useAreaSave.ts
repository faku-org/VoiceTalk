import { useEffect, useRef, useState } from 'react'
import type { PreferencesPatch } from '@/app/prefsTypes'
import { usePrefs } from '@/app/prefsContext'
import { createAutosaver, type Autosaver } from './autosave'
import type { Issue } from './validation'

export type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string }

/**
 * Per-area save. The button stays and is never disabled: pressing it with problems shows the summary instead.
 * On top of it the area saves itself ~1 s after the last change, but only while every value is valid (an
 * intermediate "20" on the way to "2000" is not saved as long as it is out of range) and without raising the
 * summary: errors there appear when the button is pressed. `build` returns the patch to send.
 */
export function useAreaSave(issues: Issue[], build: () => PreferencesPatch) {
  const { update } = usePrefs()
  const [state, setState] = useState<SaveState>({ kind: 'idle' })
  const [attempted, setAttempted] = useState(false)
  const [touched, setTouched] = useState(false)

  // JSON is the comparison key; NaN becomes null, which is fine because `issues` blocks it anyway.
  const snapshot = JSON.stringify(build())
  const send = async () => {
    setState({ kind: 'saving' })
    const error = await update(build())
    setState(error ? { kind: 'error', message: error } : { kind: 'saved' })
  }
  // The saver outlives renders, so it calls the newest `send` (which closes over the newest draft).
  const sendRef = useRef(send)
  useEffect(() => {
    sendRef.current = send
  })
  const [saver] = useState<Autosaver>(() =>
    createAutosaver({ initial: snapshot, save: () => sendRef.current() }),
  )

  const valid = issues.length === 0
  useEffect(() => {
    if (!touched) return
    if (valid) saver.schedule(snapshot)
    else saver.cancel()
  }, [touched, valid, snapshot, saver])

  // Leaving the area inside the wait saves what is pending instead of losing it.
  useEffect(() => {
    return () => saver.flush()
  }, [saver])

  const save = async () => {
    setAttempted(true)
    if (!valid) return
    saver.markSaved(snapshot)
    await send()
  }

  return {
    save,
    state,
    // Before the first attempt the fields speak for themselves; after it the
    // summary keeps listing what is still wrong while the user types.
    shownIssues: attempted ? issues : [],
    dirty: () => {
      setState({ kind: 'idle' })
      setTouched(true)
    },
  }
}
