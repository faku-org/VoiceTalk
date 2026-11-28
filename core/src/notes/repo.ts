import type { Database } from 'bun:sqlite'
import { fromBlob, toBlob } from '../rag/index.ts'
import { parseVisuals } from './visuals.ts'
import type {
  Note,
  NoteKind,
  NoteView,
  Session,
  SessionStatus,
  SpeakerId,
  Summary,
  UtteranceRow,
} from './types.ts'

export interface SessionRepo {
  create(
    session: Pick<Session, 'id' | 'startedAt' | 'location'> & {
      source?: string
    },
  ): void
  get(id: string): Session | null
  /** Newest first. `source` keeps only that session source ('journal', 'call', a platform key). */
  list(limit: number, offset: number, source?: string): Session[]
  end(id: string, endedAt: number, status: SessionStatus): void
  setTitle(id: string, title: string): void
  /** Sessions still marked active (a crash or a forced quit left them open). */
  listActive(): Session[]
  delete(id: string): void
}

export interface UtteranceRepo {
  add(row: UtteranceRow): void
  list(sessionId: string): UtteranceRow[]
  count(sessionId: string): number
  /** Replaces the text of a line, keeping what was heard in `original`. Null when the line does not exist. */
  correct(sessionId: string, id: string, text: string): UtteranceRow | null
  mark(sessionId: string, id: string, marked: boolean): UtteranceRow | null
  /** Adds or removes a marked stretch of words inside a line. Null when the line does not exist. */
  highlight(
    sessionId: string,
    id: string,
    snippet: string,
    on: boolean,
  ): UtteranceRow | null
}

/** Links between sessions made by hand. Pairs have no direction. */
export interface SessionLinkRepo {
  link(a: string, b: string, at: number): void
  unlink(a: string, b: string): void
  /** Ids linked to `sessionId`, newest link first. */
  list(sessionId: string): string[]
}

export interface NewNote {
  sessionId: string | null
  kind: NoteKind
  body: string
  createdAt: number
  location: string
  speakers: SpeakerId[]
  embedding: Float32Array | null
}

export interface NoteRepo {
  add(note: NewNote): Note
  get(id: number): Note | null
  /** Every note of the given kinds, newest first. Internal notes are for the model: never hand them to GraphQL. */
  all(kinds: NoteKind[]): Note[]
  /** External notes only: the single entry point the GraphQL layer uses. */
  listExternal(sessionId: string): NoteView[]
  setEmbedding(id: number, embedding: Float32Array): void
}

export interface SummaryRepo {
  save(summary: Summary): void
  get(sessionId: string): Summary | null
}

interface SessionDbRow {
  id: string
  started_at: number
  ended_at: number | null
  location: string
  title: string | null
  status: SessionStatus
  source: string
}

const toSession = (r: SessionDbRow): Session => ({
  id: r.id,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  location: r.location,
  title: r.title,
  status: r.status,
  source: r.source,
})

export class SqliteSessionRepo implements SessionRepo {
  constructor(private readonly db: Database) {}

  create(
    s: Pick<Session, 'id' | 'startedAt' | 'location'> & { source?: string },
  ): void {
    this.db.run(
      `INSERT INTO sessions (id, started_at, location, status, source) VALUES (?, ?, ?, 'active', ?)
       ON CONFLICT(id) DO NOTHING`,
      [s.id, s.startedAt, s.location, s.source ?? 'call'],
    )
  }

  get(id: string): Session | null {
    const r = this.db
      .query<SessionDbRow, [string]>('SELECT * FROM sessions WHERE id = ?')
      .get(id)
    return r ? toSession(r) : null
  }

  list(limit: number, offset: number, source?: string): Session[] {
    return this.db
      .query<SessionDbRow, [string | null, number, number]>(
        'SELECT * FROM sessions WHERE (?1 IS NULL OR source = ?1) ORDER BY started_at DESC, id LIMIT ?2 OFFSET ?3',
      )
      .all(source ?? null, limit, offset)
      .map(toSession)
  }

  end(id: string, endedAt: number, status: SessionStatus): void {
    this.db.run('UPDATE sessions SET ended_at = ?, status = ? WHERE id = ?', [
      endedAt,
      status,
      id,
    ])
  }

  setTitle(id: string, title: string): void {
    this.db.run('UPDATE sessions SET title = ? WHERE id = ?', [title, id])
  }

  listActive(): Session[] {
    return this.db
      .query<SessionDbRow, []>("SELECT * FROM sessions WHERE status = 'active'")
      .all()
      .map(toSession)
  }

  delete(id: string): void {
    this.db.run('DELETE FROM sessions WHERE id = ?', [id])
  }
}

interface UtteranceDbRow {
  id: string
  session_id: string
  speaker: SpeakerId
  label: string | null
  t_start: number
  t_end: number
  text: string
  source: 'stt' | 'agent' | 'capture'
  speaker_name: string | null
  marked: number
  highlights: string
  original: string | null
}

function parseHighlights(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json)
    return Array.isArray(v)
      ? v.filter((s): s is string => typeof s === 'string')
      : []
  } catch {
    return []
  }
}

const MAX_HIGHLIGHTS = 20

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean)

/** True when the snippet's words appear one after another in the text. */
function containsWords(text: string, snippet: string): boolean {
  const t = words(text)
  const s = words(snippet)
  if (s.length === 0) return false
  for (let i = 0; i + s.length <= t.length; i++)
    if (s.every((w, k) => t[i + k] === w)) return true
  return false
}

const toUtterance = (r: UtteranceDbRow): UtteranceRow => ({
  id: r.id,
  sessionId: r.session_id,
  speaker: r.speaker,
  label: r.label,
  tStart: r.t_start,
  tEnd: r.t_end,
  text: r.text,
  source: r.source,
  speakerName: r.speaker_name,
  marked: r.marked === 1,
  highlights: parseHighlights(r.highlights),
  original: r.original,
})

export class SqliteUtteranceRepo implements UtteranceRepo {
  constructor(private readonly db: Database) {}

  add(u: UtteranceRow): void {
    this.db.run(
      `INSERT INTO utterances (id, session_id, speaker, label, t_start, t_end, text, source, speaker_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET text = excluded.text, t_end = excluded.t_end`,
      [
        u.id,
        u.sessionId,
        u.speaker,
        u.label ?? null,
        u.tStart,
        u.tEnd,
        u.text,
        u.source,
        u.speakerName ?? null,
      ],
    )
  }

  list(sessionId: string): UtteranceRow[] {
    return this.db
      .query<UtteranceDbRow, [string]>(
        'SELECT * FROM utterances WHERE session_id = ? ORDER BY t_start, rowid',
      )
      .all(sessionId)
      .map(toUtterance)
  }

  private get(sessionId: string, id: string): UtteranceRow | null {
    const r = this.db
      .query<UtteranceDbRow, [string, string]>(
        'SELECT * FROM utterances WHERE session_id = ? AND id = ?',
      )
      .get(sessionId, id)
    return r ? toUtterance(r) : null
  }

  correct(sessionId: string, id: string, text: string): UtteranceRow | null {
    const before = this.get(sessionId, id)
    if (!before) return null
    // A marked stretch that the correction rewrote is gone with it.
    const kept = (before.highlights ?? []).filter((h) => containsWords(text, h))
    this.db.run(
      `UPDATE utterances SET original = COALESCE(original, text), text = ?, highlights = ?
       WHERE session_id = ? AND id = ?`,
      [text, JSON.stringify(kept), sessionId, id],
    )
    return this.get(sessionId, id)
  }

  highlight(
    sessionId: string,
    id: string,
    snippet: string,
    on: boolean,
  ): UtteranceRow | null {
    const row = this.get(sessionId, id)
    if (!row) return null
    const clean = snippet.trim()
    const current = row.highlights ?? []
    const rest = current.filter(
      (h) => words(h).join(' ') !== words(clean).join(' '),
    )
    if (
      on &&
      (!containsWords(row.text, clean) || rest.length >= MAX_HIGHLIGHTS)
    )
      return row
    const next = on ? [...rest, clean] : rest
    this.db.run(
      'UPDATE utterances SET highlights = ? WHERE session_id = ? AND id = ?',
      [JSON.stringify(next), sessionId, id],
    )
    return this.get(sessionId, id)
  }

  mark(sessionId: string, id: string, marked: boolean): UtteranceRow | null {
    const res = this.db.run(
      'UPDATE utterances SET marked = ? WHERE session_id = ? AND id = ?',
      [marked ? 1 : 0, sessionId, id],
    )
    return res.changes > 0 ? this.get(sessionId, id) : null
  }

  count(sessionId: string): number {
    return (
      this.db
        .query<{ n: number }, [string]>(
          'SELECT COUNT(*) AS n FROM utterances WHERE session_id = ?',
        )
        .get(sessionId)?.n ?? 0
    )
  }
}

export class SqliteSessionLinkRepo implements SessionLinkRepo {
  constructor(private readonly db: Database) {}

  link(a: string, b: string, at: number): void {
    if (a === b) return
    const [lo, hi] = a < b ? [a, b] : [b, a]
    this.db.run(
      'INSERT INTO session_links (a, b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      [lo, hi, at],
    )
  }

  unlink(a: string, b: string): void {
    const [lo, hi] = a < b ? [a, b] : [b, a]
    this.db.run('DELETE FROM session_links WHERE a = ? AND b = ?', [lo, hi])
  }

  list(sessionId: string): string[] {
    return this.db
      .query<{ other: string }, [string, string, string]>(
        `SELECT CASE WHEN a = ?1 THEN b ELSE a END AS other FROM session_links
         WHERE a = ?2 OR b = ?3 ORDER BY created_at DESC`,
      )
      .all(sessionId, sessionId, sessionId)
      .map((r) => r.other)
  }
}

interface NoteDbRow {
  id: number
  session_id: string | null
  kind: NoteKind
  body: string
  created_at: number
  location: string
  speakers: string
  embedding: Uint8Array | null
}

function parseJsonList(json: string): unknown[] {
  try {
    const v: unknown = JSON.parse(json)
    if (Array.isArray(v)) return v
  } catch {
    // fall through
  }
  return []
}

const toNote = (r: NoteDbRow): Note => ({
  id: r.id,
  sessionId: r.session_id,
  kind: r.kind,
  body: r.body,
  createdAt: r.created_at,
  location: r.location,
  speakers: parseJsonList(r.speakers).filter(
    (s): s is SpeakerId => s === 'user' || s === 'agent' || s === 'remote',
  ),
  embedding: r.embedding ? fromBlob(r.embedding) : null,
})

export class SqliteNoteRepo implements NoteRepo {
  constructor(private readonly db: Database) {}

  add(n: NewNote): Note {
    const res = this.db.run(
      `INSERT INTO notes (session_id, kind, body, created_at, location, speakers, embedding)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        n.sessionId,
        n.kind,
        n.body,
        n.createdAt,
        n.location,
        JSON.stringify(n.speakers),
        n.embedding ? toBlob(n.embedding) : null,
      ],
    )
    return { ...n, id: Number(res.lastInsertRowid) }
  }

  get(id: number): Note | null {
    const r = this.db
      .query<NoteDbRow, [number]>('SELECT * FROM notes WHERE id = ?')
      .get(id)
    return r ? toNote(r) : null
  }

  all(kinds: NoteKind[]): Note[] {
    if (kinds.length === 0) return []
    const marks = kinds.map(() => '?').join(', ')
    return this.db
      .query<NoteDbRow, NoteKind[]>(
        `SELECT * FROM notes WHERE kind IN (${marks}) ORDER BY created_at DESC, id DESC`,
      )
      .all(...kinds)
      .map(toNote)
  }

  listExternal(sessionId: string): NoteView[] {
    return this.db
      .query<NoteDbRow, [string]>(
        "SELECT * FROM notes WHERE session_id = ? AND kind = 'external' ORDER BY created_at, id",
      )
      .all(sessionId)
      .map((r) => {
        const { embedding: _embedding, ...view } = toNote(r)
        return view
      })
  }

  setEmbedding(id: number, embedding: Float32Array): void {
    this.db.run('UPDATE notes SET embedding = ? WHERE id = ?', [
      toBlob(embedding),
      id,
    ])
  }
}

interface SummaryDbRow {
  session_id: string
  summary: string
  open_questions: string
  raised: string
  visuals: string
}

const strings = (json: string): string[] =>
  parseJsonList(json).filter((s): s is string => typeof s === 'string')

export class SqliteSummaryRepo implements SummaryRepo {
  constructor(private readonly db: Database) {}

  save(s: Summary): void {
    this.db.run(
      `INSERT INTO summaries (session_id, summary, open_questions, raised, visuals) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET summary = excluded.summary,
         open_questions = excluded.open_questions, raised = excluded.raised, visuals = excluded.visuals`,
      [
        s.sessionId,
        s.summary,
        JSON.stringify(s.openQuestions),
        JSON.stringify(s.raised),
        JSON.stringify(s.visuals ?? []),
      ],
    )
  }

  get(sessionId: string): Summary | null {
    const r = this.db
      .query<SummaryDbRow, [string]>(
        'SELECT * FROM summaries WHERE session_id = ?',
      )
      .get(sessionId)
    return r
      ? {
          sessionId: r.session_id,
          summary: r.summary,
          openQuestions: strings(r.open_questions),
          raised: strings(r.raised),
          visuals: parseVisuals(parseJsonList(r.visuals)),
        }
      : null
  }
}
