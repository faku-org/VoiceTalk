import { useEffect } from 'react'
import { accentStore, applyAccent } from '@/lib/accent'

/** Paints the saved accent color and follows changes from Preferencias. */
export function useAccent(): void {
  useEffect(() => {
    applyAccent(accentStore.get())
    return accentStore.subscribe(() => applyAccent(accentStore.get()))
  }, [])
}
