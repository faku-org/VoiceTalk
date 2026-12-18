import { useEffect } from 'react'
import {
  accentStore,
  applyAccent,
  applyBackgroundImage,
  bgImageStore,
} from '@/lib/accent'

/** Paints the saved accent color and background image and follows changes from Preferencias. */
export function useAccent(): void {
  useEffect(() => {
    const paint = () => {
      applyAccent(accentStore.get())
      applyBackgroundImage(bgImageStore.get())
    }
    paint()
    const offAccent = accentStore.subscribe(paint)
    const offImage = bgImageStore.subscribe(paint)
    return () => {
      offAccent()
      offImage()
    }
  }, [])
}
