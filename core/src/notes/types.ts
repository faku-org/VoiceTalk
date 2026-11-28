import type { Visual } from './visuals.ts'
export type SessionStatus = 'active' | 'ended' | 'interrupted'
export type NoteKind = 'internal' | 'external'
export type SpeakerId = 'user' | 'agent' | 'remote'

export interface Session {
  id: string
  startedAt: number
  endedAt: number | null
  location: string
  title: string | null
  status: SessionStatus
  /** 'call' for a voice call, 'discord' for a Discord channel (ADR 0010), or the platform key of a captured call (ADR 0009). */
  source: string
}

export interface UtteranceRow {
  id: string
  sessionId: string
  speaker: SpeakerId
  /** Display name of a remote speaker; null for user and agent. */
  label?: string | null
  tStart: number
  tEnd: number
  text: string
  source: 'stt' | 'agent' | 'capture'
  /** Real name of the speaker in a multi-speaker session (Discord display name). */
  speakerName?: string | null
  /** Marked while reviewing a journal. */
  marked?: boolean
  /** Stretches of words marked inside the line, as written. */
  highlights?: string[]
  /** What the STT heard, once the line has been corrected by hand. */
  original?: string | null
}

export interface Note {
  id: number
  sessionId: string | null
  kind: NoteKind
  body: string
  createdAt: number
  location: string
  speakers: SpeakerId[]
  /** Null when the embedder was down at write time. */
  embedding: Float32Array | null
}

export interface Summary {
  sessionId: string
  summary: string
  openQuestions: string[]
  raised: string[]
  /** Blocks the model chose to draw (closed catalog, see visuals.ts). */
  visuals: Visual[]
}

/** A note without its vector: what search and the UI-facing layers see. */
export type NoteView = Omit<Note, 'embedding'>
