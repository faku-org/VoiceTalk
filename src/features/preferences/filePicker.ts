import { open } from '@tauri-apps/plugin-dialog'
import { inTauri } from '@/app/coreClient'

/**
 * Native file dialog (one file). Returns null when the user cancels, and also outside Tauri, where there is
 * no dialog: callers offer manual input of the path.
 */
export async function pickFile(title: string): Promise<string | null> {
  if (!inTauri()) return null
  const result = await open({ directory: false, multiple: false, title })
  return typeof result === 'string' ? result : null
}
