import { createLocalStore } from '@/lib/localStore'

/** The sidebar can be hidden to give the content the whole window; remembered per installation. */
export const sidebarHiddenStore = createLocalStore<boolean>(
  'voicetalk.sidebar-hidden',
  false,
  (raw) => (typeof raw === 'boolean' ? raw : null),
)
