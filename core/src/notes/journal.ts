import type {
  SessionLinkRepo,
  SessionRepo,
  SummaryRepo,
  UtteranceRepo,
} from './repo.ts'
import type { NoteSearch } from './search.ts'
import type { Session } from './types.ts'

// Finding and relating journals (ADR 0020). Search is literal (what you said, word for word) plus semantic
// (what a note means), merged. Relations are the links made by hand plus two automatic ones computed on read.

/** Cosine under this is not "the same subject" for EmbeddingGemma notes. */
const SEMANTIC_MIN = 0.45
const RELATED_MIN = 0.35
const RELATED_MAX = 8
const SNIPPET = 140
const SCAN_LIMIT = 5000

export interface SessionHit {
  session: Session
  /** The line or note that matched. */
  snippet: string
  literal: boolean
  semantic: boolean
  score: number
}

export type RelationKind = 'manual' | 'topic' | 'semantic'

export interface RelatedSession {
  session: Session
  via: RelationKind
  score: number
}

export interface JournalIndex {
  search(
    query: string,
    opts?: { source?: string; limit?: number },
  ): Promise<SessionHit[]>
  related(sessionId: string): Promise<RelatedSession[]>
}

/** Lowercase, accents off, so "camion" finds "camión". */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
}

function snippetAround(text: string, folded: string, needle: string): string {
  const at = folded.indexOf(needle)
  if (at < 0 || text.length <= SNIPPET) return text.slice(0, SNIPPET)
  const from = Math.max(0, at - 40)
  const piece = text.slice(from, from + SNIPPET)
  return `${from > 0 ? '…' : ''}${piece}${from + SNIPPET < text.length ? '…' : ''}`
}

export function createJournalIndex(deps: {
  sessions: SessionRepo
  utterances: UtteranceRepo
  summaries: SummaryRepo
  links: SessionLinkRepo
  search: NoteSearch
}): JournalIndex {
  const all = (source?: string): Session[] =>
    deps.sessions.list(SCAN_LIMIT, 0, source)

  return {
    async search(query, opts = {}) {
      const q = fold(query.trim())
      if (!q) return []
      const limit = Math.min(Math.max(1, opts.limit ?? 30), 100)
      const sessions = all(opts.source)
      const byId = new Map(sessions.map((s) => [s.id, s]))
      const hits = new Map<string, SessionHit>()

      for (const s of sessions) {
        let snippet = ''
        let literal = false
        const title = s.title ?? ''
        if (title && fold(title).includes(q)) {
          snippet = title
          literal = true
        }
        if (!literal) {
          for (const u of deps.utterances.list(s.id)) {
            const folded = fold(u.text)
            if (folded.includes(q)) {
              snippet = snippetAround(u.text, folded, q)
              literal = true
              break
            }
          }
        }
        if (!literal) {
          const summary = deps.summaries.get(s.id)?.summary ?? ''
          const folded = fold(summary)
          if (folded.includes(q)) {
            snippet = snippetAround(summary, folded, q)
            literal = true
          }
        }
        if (literal)
          hits.set(s.id, {
            session: s,
            snippet,
            literal: true,
            semantic: false,
            score: 1,
          })
      }

      for (const h of await deps.search.search(query, 40, {
        kinds: ['external'],
        minScore: SEMANTIC_MIN,
      })) {
        const session = h.sessionId ? byId.get(h.sessionId) : undefined
        if (!session) continue
        const prev = hits.get(session.id)
        if (prev) {
          prev.semantic = true
          prev.score += 0.1
        } else {
          hits.set(session.id, {
            session,
            snippet: h.text.slice(0, SNIPPET),
            literal: false,
            semantic: true,
            score: h.score,
          })
        }
      }

      return [...hits.values()]
        .sort(
          (a, b) =>
            b.score - a.score || b.session.startedAt - a.session.startedAt,
        )
        .slice(0, limit)
    },

    async related(sessionId) {
      const own = deps.sessions.get(sessionId)
      if (!own) return []
      const out = new Map<string, RelatedSession>()
      const put = (id: string, via: RelationKind, score: number) => {
        const session = deps.sessions.get(id)
        if (!session || id === sessionId) return
        const prev = out.get(id)
        if (prev && prev.score >= score) return
        out.set(id, { session, via, score })
      }

      const manual = deps.links.list(sessionId)
      for (const id of manual) put(id, 'manual', 1)

      const summary = deps.summaries.get(sessionId)
      const topics = new Set((summary?.raised ?? []).map(fold).filter(Boolean))
      if (topics.size > 0) {
        for (const other of all()) {
          if (other.id === sessionId) continue
          const shared = (deps.summaries.get(other.id)?.raised ?? []).filter(
            (t) => topics.has(fold(t)),
          ).length
          if (shared > 0)
            put(other.id, 'topic', Math.min(0.9, 0.35 + shared * 0.2))
        }
      }

      const text = [own.title, summary?.summary].filter(Boolean).join('. ')
      if (text) {
        for (const h of await deps.search.search(text, 20, {
          kinds: ['external'],
          excludeSession: sessionId,
          minScore: SEMANTIC_MIN,
        })) {
          if (h.sessionId) put(h.sessionId, 'semantic', h.score)
        }
      }

      const manualSet = new Set(manual)
      return [...out.values()]
        .filter((r) => manualSet.has(r.session.id) || r.score >= RELATED_MIN)
        .sort(
          (a, b) =>
            Number(manualSet.has(b.session.id)) -
              Number(manualSet.has(a.session.id)) || b.score - a.score,
        )
        .slice(0, RELATED_MAX + manual.length)
    },
  }
}
