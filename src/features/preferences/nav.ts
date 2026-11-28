import { createContext, use } from 'react'

export type Area =
  | 'assistant'
  | 'keys'
  | 'decisions'
  | 'folders'
  | 'location'
  | 'capture'
  | 'appearance'
  | 'shortcuts'
  | 'updates'
  | 'services'

export interface PreferencesNav {
  go: (area: Area) => void
}

export const PreferencesNavContext = createContext<PreferencesNav | null>(null)

/** Lets an area send the user to another one ("agrega la clave en Claves"). A no-op outside Preferencias. */
export function usePreferencesNav(): PreferencesNav {
  return use(PreferencesNavContext) ?? { go: () => {} }
}
