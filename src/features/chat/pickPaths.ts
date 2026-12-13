import { open } from '@tauri-apps/plugin-dialog'
import { inTauri } from '@/app/coreClient'

/** Native dialog for files or one folder. Empty outside Tauri or when cancelled (`<path>` in the text still works). */
export async function pickPaths(kind: 'files' | 'folder'): Promise<string[]> {
  if (!inTauri()) return []
  const result = await open(
    kind === 'folder'
      ? { directory: true, multiple: false, title: 'Adjuntar una carpeta' }
      : { directory: false, multiple: true, title: 'Adjuntar archivos' },
  )
  if (typeof result === 'string') return [result]
  return Array.isArray(result) ? result : []
}
