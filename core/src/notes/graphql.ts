import type { Builder } from '../graphql/schema.ts'
import type { RelatedSession, SessionHit } from './journal.ts'
import type { NoteView, Session, Summary, UtteranceRow } from './types.ts'

const MAX_PAGE = 200
const MAX_LINE = 4000

/**
 * Sessions surface: `sessions`, `session(id)`. Read-only, and it reads notes only through `listExternal`, so
 * internal notes (the model's private memory) and note embeddings have no path into the schema.
 */
export function registerNotes(builder: Builder): void {
  const UtteranceType = builder
    .objectRef<UtteranceRow>('SessionUtterance')
    .implement({
      fields: (t) => ({
        id: t.exposeString('id'),
        speaker: t.exposeString('speaker'),
        label: t.string({ nullable: true, resolve: (u) => u.label }),
        text: t.exposeString('text'),
        // Real name of the speaker (Discord display name); null for the mic call.
        speakerName: t.string({
          nullable: true,
          resolve: (u) => u.speakerName ?? null,
        }),
        tStart: t.exposeFloat('tStart'),
        tEnd: t.exposeFloat('tEnd'),
        // Review: a line marked by the user, and what the STT heard once it was corrected by hand.
        marked: t.boolean({ resolve: (u) => u.marked === true }),
        // Stretches of words marked inside the line.
        highlights: t.stringList({ resolve: (u) => u.highlights ?? [] }),
        original: t.string({
          nullable: true,
          resolve: (u) => u.original ?? null,
        }),
      }),
    })

  const SummaryType = builder.objectRef<Summary>('SessionSummary').implement({
    fields: (t) => ({
      summary: t.exposeString('summary'),
      openQuestions: t.exposeStringList('openQuestions'),
      raised: t.exposeStringList('raised'),
      // JSON of the blocks (closed catalog). The webview validates it again before drawing.
      visuals: t.string({ resolve: (s) => JSON.stringify(s.visuals ?? []) }),
    }),
  })

  const NoteType = builder.objectRef<NoteView>('ExternalNote').implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      body: t.exposeString('body'),
      createdAt: t.exposeFloat('createdAt'),
      location: t.exposeString('location'),
      speakers: t.exposeStringList('speakers'),
    }),
  })

  const SessionType = builder.objectRef<Session>('Session').implement({
    fields: (t) => ({
      id: t.exposeString('id'),
      startedAt: t.exposeFloat('startedAt'),
      endedAt: t.float({ nullable: true, resolve: (s) => s.endedAt }),
      location: t.exposeString('location'),
      title: t.string({ nullable: true, resolve: (s) => s.title }),
      status: t.exposeString('status'),
      source: t.exposeString('source'),
      utteranceCount: t.int({
        resolve: (s, _a, ctx) => ctx.services().notes.utterances.count(s.id),
      }),
      utterances: t.field({
        type: [UtteranceType],
        resolve: (s, _a, ctx) => ctx.services().notes.utterances.list(s.id),
      }),
      summary: t.field({
        type: SummaryType,
        nullable: true,
        resolve: (s, _a, ctx) => ctx.services().notes.summaries.get(s.id),
      }),
      externalNotes: t.field({
        type: [NoteType],
        resolve: (s, _a, ctx) => ctx.services().notes.notes.listExternal(s.id),
      }),
    }),
  })

  const HitType = builder.objectRef<SessionHit>('SessionHit').implement({
    fields: (t) => ({
      session: t.field({ type: SessionType, resolve: (h) => h.session }),
      snippet: t.exposeString('snippet'),
      literal: t.exposeBoolean('literal'),
      semantic: t.exposeBoolean('semantic'),
      score: t.exposeFloat('score'),
    }),
  })

  const RelatedType = builder
    .objectRef<RelatedSession>('RelatedSession')
    .implement({
      fields: (t) => ({
        session: t.field({ type: SessionType, resolve: (r) => r.session }),
        // manual: linked by the user. topic: shares a topic. semantic: a similar note.
        via: t.exposeString('via'),
        score: t.exposeFloat('score'),
      }),
    })

  builder.mutationFields((t) => ({
    correctUtterance: t.field({
      type: UtteranceType,
      nullable: true,
      args: {
        sessionId: t.arg.string({ required: true }),
        utteranceId: t.arg.string({ required: true }),
        text: t.arg.string({ required: true }),
      },
      resolve: (_root, args, ctx) => {
        const text = args.text.trim()
        if (!text || text.length > MAX_LINE)
          throw new Error(
            `El texto debe tener entre 1 y ${MAX_LINE} caracteres.`,
          )
        return ctx
          .services()
          .notes.utterances.correct(args.sessionId, args.utteranceId, text)
      },
    }),
    markUtterance: t.field({
      type: UtteranceType,
      nullable: true,
      args: {
        sessionId: t.arg.string({ required: true }),
        utteranceId: t.arg.string({ required: true }),
        marked: t.arg.boolean({ required: true }),
      },
      resolve: (_root, args, ctx) =>
        ctx
          .services()
          .notes.utterances.mark(args.sessionId, args.utteranceId, args.marked),
    }),
    highlightUtterance: t.field({
      type: UtteranceType,
      nullable: true,
      args: {
        sessionId: t.arg.string({ required: true }),
        utteranceId: t.arg.string({ required: true }),
        text: t.arg.string({ required: true }),
        on: t.arg.boolean({ required: true }),
      },
      resolve: (_root, args, ctx) => {
        const text = args.text.trim()
        if (!text || text.length > MAX_LINE)
          throw new Error(
            `El texto debe tener entre 1 y ${MAX_LINE} caracteres.`,
          )
        return ctx
          .services()
          .notes.utterances.highlight(
            args.sessionId,
            args.utteranceId,
            text,
            args.on,
          )
      },
    }),
    linkSessions: t.boolean({
      args: {
        a: t.arg.string({ required: true }),
        b: t.arg.string({ required: true }),
      },
      resolve: (_root, args, ctx) => {
        const { sessions, links } = ctx.services().notes
        if (args.a === args.b || !sessions.get(args.a) || !sessions.get(args.b))
          return false
        links.link(args.a, args.b, Date.now())
        return true
      },
    }),
    unlinkSessions: t.boolean({
      args: {
        a: t.arg.string({ required: true }),
        b: t.arg.string({ required: true }),
      },
      resolve: (_root, args, ctx) => {
        ctx.services().notes.links.unlink(args.a, args.b)
        return true
      },
    }),
  }))

  builder.queryFields((t) => ({
    // Literal (what was said) plus semantic (what the notes mean) search over sessions.
    searchSessions: t.field({
      type: [HitType],
      args: {
        query: t.arg.string({ required: true }),
        source: t.arg.string(),
        limit: t.arg.int(),
      },
      resolve: (_root, args, ctx) =>
        ctx.services().notes.journal.search(args.query, {
          source: args.source ?? undefined,
          limit: args.limit ?? undefined,
        }),
    }),
    // Linked by hand first, then by shared topics and similar notes.
    relatedSessions: t.field({
      type: [RelatedType],
      args: { sessionId: t.arg.string({ required: true }) },
      resolve: (_root, args, ctx) =>
        ctx.services().notes.journal.related(args.sessionId),
    }),
    sessions: t.field({
      type: [SessionType],
      args: {
        limit: t.arg.int(),
        offset: t.arg.int(),
        // Keeps one session source: 'journal', 'call' or a platform key. Absent lists everything.
        source: t.arg.string(),
      },
      resolve: (_root, args, ctx) =>
        ctx
          .services()
          .notes.sessions.list(
            Math.min(Math.max(1, args.limit ?? 50), MAX_PAGE),
            Math.max(0, args.offset ?? 0),
            args.source ?? undefined,
          ),
    }),
    session: t.field({
      type: SessionType,
      nullable: true,
      args: { id: t.arg.string({ required: true }) },
      resolve: (_root, args, ctx) => ctx.services().notes.sessions.get(args.id),
    }),
  }))
}
