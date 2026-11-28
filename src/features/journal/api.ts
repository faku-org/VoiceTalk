import { gql } from '@/app/coreClient'

/** A line of a journal as the review sees it: what is said now, whether it is marked, what was heard. */
export interface ReviewLine {
  id: string
  text: string
  marked: boolean
  /** What the STT heard, once the line was corrected by hand. */
  original: string | null
}

const LINE = 'id text marked original'

export async function correctUtterance(
  sessionId: string,
  utteranceId: string,
  text: string,
): Promise<void> {
  await gql(
    `mutation($s: String!, $u: String!, $t: String!) {
      correctUtterance(sessionId: $s, utteranceId: $u, text: $t) { ${LINE} } }`,
    { s: sessionId, u: utteranceId, t: text },
  )
}

export async function markUtterance(
  sessionId: string,
  utteranceId: string,
  marked: boolean,
): Promise<void> {
  await gql(
    `mutation($s: String!, $u: String!, $m: Boolean!) {
      markUtterance(sessionId: $s, utteranceId: $u, marked: $m) { ${LINE} } }`,
    { s: sessionId, u: utteranceId, m: marked },
  )
}

export interface SessionCard {
  id: string
  title: string | null
  startedAt: number
  endedAt: number | null
  source: string
}

export interface JournalRow extends SessionCard {
  utteranceCount: number
  summary: { summary: string; raised: string[] } | null
}

const CARD = 'id title startedAt endedAt source'

/** Every journal, newest first, with its summary and topics: the library groups them by day and topic. */
export async function fetchJournals(): Promise<JournalRow[]> {
  const data = await gql<{ sessions: JournalRow[] }>(
    `{ sessions(limit: 200, source: "journal") { ${CARD} utteranceCount summary { summary raised } } }`,
  )
  return data.sessions
}

export interface JournalDetailData extends SessionCard {
  utterances: ReviewLine[]
  summary: { summary: string; raised: string[] } | null
}

/** One journal with its lines (marks and corrections included) and summary. Only the user's own lines. */
export async function fetchJournal(
  id: string,
): Promise<JournalDetailData | null> {
  const data = await gql<{
    session:
      | (Omit<JournalDetailData, 'utterances'> & {
          utterances: Array<ReviewLine & { speaker: string }>
        })
      | null
  }>(
    `query($id: String!) { session(id: $id) { ${CARD}
      utterances { ${LINE} speaker } summary { summary raised } } }`,
    { id },
  )
  const s = data.session
  if (!s) return null
  return {
    ...s,
    utterances: s.utterances
      .filter((u) => u.speaker === 'user')
      .map(({ id: lineId, text, marked, original }) => ({
        id: lineId,
        text,
        marked,
        original,
      })),
  }
}

export interface SearchHit {
  session: SessionCard
  snippet: string
  literal: boolean
  semantic: boolean
  score: number
}

export async function searchJournals(query: string): Promise<SearchHit[]> {
  const data = await gql<{ searchSessions: SearchHit[] }>(
    `query($q: String!) { searchSessions(query: $q, source: "journal", limit: 30) {
      snippet literal semantic score session { ${CARD} } } }`,
    { q: query },
  )
  return data.searchSessions
}

export interface RelatedRow {
  session: SessionCard
  via: 'manual' | 'topic' | 'semantic'
  score: number
}

export async function fetchRelated(sessionId: string): Promise<RelatedRow[]> {
  const data = await gql<{ relatedSessions: RelatedRow[] }>(
    `query($id: String!) { relatedSessions(sessionId: $id) { via score session { ${CARD} } } }`,
    { id: sessionId },
  )
  return data.relatedSessions
}

export async function linkSessions(a: string, b: string): Promise<void> {
  await gql(
    `mutation($a: String!, $b: String!) { linkSessions(a: $a, b: $b) }`,
    {
      a,
      b,
    },
  )
}

export async function unlinkSessions(a: string, b: string): Promise<void> {
  await gql(
    `mutation($a: String!, $b: String!) { unlinkSessions(a: $a, b: $b) }`,
    { a, b },
  )
}
