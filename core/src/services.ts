import type { Database } from 'bun:sqlite'
import { join } from 'node:path'
import {
  AUDIT_FILE,
  createAllowlist,
  createCodemode,
  type Codemode,
} from './codemode/index.ts'
import { loadStorageConfig, openDb, type StorageConfig } from './db/index.ts'
import { createChatService, type ChatService } from './chat/index.ts'
import { Ingester } from './ingest/index.ts'
import { liveChat } from './call/live.ts'
import {
  brainConfigKey,
  createBrainResolver,
  createChatProviderRaw,
  loadLlmConfig,
  resolveBrainConfig,
  type BrainPrefs,
  type ChatProvider,
  type LlmConfig,
} from './llm/index.ts'
import { createNotesService, type NotesService } from './notes/index.ts'
import { getPrefsStore } from './prefs/store.ts'
import {
  BruteForceVectorStore,
  createRetriever,
  GemmaEmbedder,
  hydrateStore,
  type Embedder,
  type Retriever,
  type VectorStore,
} from './rag/index.ts'

/** Phase 4 + 3 services (storage, ingest, retrieval, Code Mode, sessions and notes). GraphQL resolvers receive this as context. */
export interface Services {
  config: StorageConfig
  db: Database
  store: VectorStore
  embedder: Embedder
  retriever: Retriever
  ingester: Ingester
  codemode: Codemode
  notes: NotesService
  chat: ChatService
  close(): void
}

export function createServices(
  config: StorageConfig = loadStorageConfig(),
  overrides: {
    embedder?: Embedder
    db?: Database
    /** Decision/summary model. Defaults to the local llama-server; never the cloud brain. */
    llm?: ChatProvider | null
    /** Brain of the chat tab. Defaults to the one the call uses (`loadLlmConfig` + `createChatProvider`). */
    chatLlm?: ChatProvider | null
  } = {},
): Services {
  const db = overrides.db ?? openDb(config.dataDir)
  const store = new BruteForceVectorStore()
  hydrateStore(db, store)
  const embedder =
    overrides.embedder ??
    new GemmaEmbedder({ url: config.embedUrl, model: config.embedModel })
  const allowlist = createAllowlist(config.folders)
  const retriever = createRetriever({ db, store, embedder })
  const ingester = new Ingester({ db, store, embedder, allowlist })
  const llmConfig = loadLlmConfig()
  // Decision model: its own preferences (local or any API provider), cached per resolved config.
  let decisionKey: string | null = null
  let decision: ChatProvider | null = null
  const liveDecisionLlm = (): ChatProvider =>
    liveChat(() => {
      let cfg: LlmConfig = {
        ...llmConfig,
        effort: 'off',
        style: 'tranquilo',
        systemPrompt: '',
      }
      try {
        const p = getPrefsStore().get()
        const brain: BrainPrefs = {
          provider: p.decision.provider,
          model: p.decision.model,
          baseUrl: p.decision.baseUrl,
          effort: 'off',
          style: 'tranquilo',
          systemPrompt: '',
        }
        cfg = resolveBrainConfig(brain, p.llmUrl, process.env)
      } catch {
        // keep the env decision config
      }
      const key = brainConfigKey(cfg)
      if (decision === null || key !== decisionKey) {
        decision = createChatProviderRaw(cfg)
        decisionKey = key
      }
      return decision
    })
  const notes = createNotesService({
    db,
    embedder,
    llm: overrides.llm === undefined ? liveDecisionLlm() : overrides.llm,
    prefs: () => {
      const p = getPrefsStore().get()
      return {
        threshold: p.thresholds.respondConfidence,
        location: p.location.manual,
      }
    },
  })
  const chat = createChatService({
    db,
    notes,
    llm:
      overrides.chatLlm === undefined
        ? liveChat(
            createBrainResolver({
              env: process.env,
              prefs: () => getPrefsStore().get(),
            }),
          )
        : overrides.chatLlm,
  })
  const codemode = createCodemode({
    ctx: { allowlist, retriever, notes: notes.search },
    auditPath: join(config.dataDir, AUDIT_FILE),
  })
  return {
    config,
    db,
    store,
    embedder,
    retriever,
    ingester,
    codemode,
    notes,
    chat,
    close() {
      ingester.stop()
      db.close()
    },
  }
}
