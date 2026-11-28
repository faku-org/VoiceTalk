import { useEffect, useState } from 'react'
import { Link2, Unlink } from 'lucide-react'
import { usePrefs } from '@/app/prefsContext'
import { formatStarted, sessionLabel } from '@/features/sessions/format'
import {
  fetchJournal,
  fetchRelated,
  linkSessions,
  unlinkSessions,
  type JournalDetailData,
  type JournalRow,
  type RelatedRow,
  type ReviewLine,
} from './api'
import { EditableLine, type Remember } from './EditableLine'
import { addVocabulary } from './text'
import { useLineEdits } from './useLineEdits'

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

const VIA: Record<RelatedRow['via'], string> = {
  manual: 'Vinculado',
  topic: 'Mismo tema',
  semantic: 'Se parece',
}

/** Journals linked to this one: the ones you linked, then the ones that share a topic or a meaning. */
function Related({
  id,
  journals,
  onSelect,
}: {
  id: string
  journals: ReadonlyArray<JournalRow>
  onSelect: (id: string) => void
}) {
  const [related, setRelated] = useState<RelatedRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    fetchRelated(id)
      .then((rows) => live && setRelated(rows))
      .catch(() => live && setError('No se pudieron cargar las relaciones.'))
    return () => {
      live = false
    }
  }, [id, version])

  const linked = new Set(
    related?.filter((r) => r.via === 'manual').map((r) => r.session.id),
  )
  const candidates = journals.filter((j) => j.id !== id && !linked.has(j.id))

  const change = async (action: () => Promise<void>) => {
    setError(null)
    try {
      await action()
      setVersion((v) => v + 1)
    } catch {
      setError('No se pudo guardar el vínculo.')
    }
  }

  return (
    <section aria-labelledby="related-title" className="space-y-3">
      <h3 id="related-title" className="text-body-lg font-semibold">
        Relacionados
      </h3>
      {error && (
        <p role="alert" className="text-meta text-danger">
          {error}
        </p>
      )}
      {related === null && !error ? (
        <p role="status" className="text-meta text-muted">
          Buscando relaciones…
        </p>
      ) : related && related.length === 0 ? (
        <p className="text-meta text-muted">
          Aún no se relaciona con otro diario. Vincula uno a mano si quieres.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {related?.map((r) => (
            <li key={r.session.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelect(r.session.id)}
                className={`min-w-0 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-left hover:bg-surface-2 ${focusRing}`}
              >
                <span className="block truncate text-body-lg">
                  {sessionLabel(r.session.title, r.session.startedAt)}
                </span>
                <span className="text-meta text-muted">
                  {VIA[r.via]} · {formatStarted(r.session.startedAt)}
                </span>
              </button>
              {r.via === 'manual' && (
                <button
                  type="button"
                  aria-label="Quitar el vínculo"
                  title="Quitar el vínculo"
                  onClick={() =>
                    void change(() => unlinkSessions(id, r.session.id))
                  }
                  className={`grid size-9 shrink-0 place-items-center rounded-control text-muted hover:text-text ${focusRing}`}
                >
                  <Unlink className="size-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {candidates.length > 0 && (
        <div className="flex items-center gap-2">
          <label htmlFor="link-pick" className="sr-only">
            Diario a vincular
          </label>
          <select
            id="link-pick"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="h-10 min-w-0 flex-1 rounded-control border border-border bg-surface px-3 text-body-lg text-text"
          >
            <option value="">Vincular con otro diario…</option>
            {candidates.map((j) => (
              <option key={j.id} value={j.id}>
                {sessionLabel(j.title, j.startedAt)} ·{' '}
                {formatStarted(j.startedAt)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!pick}
            onClick={() => {
              const target = pick
              setPick('')
              void change(() => linkSessions(id, target))
            }}
            className={`inline-flex h-10 items-center gap-2 rounded-control bg-accent px-4 text-body-lg font-medium text-on-accent disabled:opacity-50 ${focusRing}`}
          >
            <Link2 className="size-4" aria-hidden="true" />
            Vincular
          </button>
        </div>
      )}
    </section>
  )
}

/** One journal open: its summary and topics, the lines (click a word to fix it, bookmark to mark) and its links. */
export function JournalDetail({
  id,
  journals,
  onSelect,
}: {
  id: string
  journals: ReadonlyArray<JournalRow>
  onSelect: (id: string) => void
}) {
  const { prefs, update } = usePrefs()
  const [data, setData] = useState<JournalDetailData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const edits = useLineEdits(id)

  useEffect(() => {
    let live = true
    fetchJournal(id)
      .then((d) => {
        if (!live) return
        if (d) setData(d)
        else setError('Este diario ya no existe.')
      })
      .catch(() => live && setError('No se pudo abrir el diario.'))
    return () => {
      live = false
    }
  }, [id])

  if (error)
    return (
      <p role="alert" className="text-meta text-danger">
        {error}
      </p>
    )
  if (!data)
    return (
      <p role="status" className="text-meta text-muted">
        Abriendo…
      </p>
    )

  const lines = edits.merge(data.utterances)
  const correct = (
    line: ReviewLine,
    text: string,
    remember: Remember | null,
  ) => {
    void edits.correct(line, text)
    if (remember && prefs)
      void update({
        vocabulary: addVocabulary(
          prefs.vocabulary,
          remember.term,
          remember.heard,
        ),
      })
  }

  return (
    <article aria-labelledby="journal-title" className="space-y-6">
      <header className="space-y-2">
        <h3 id="journal-title" className="text-h3 font-semibold">
          {sessionLabel(data.title, data.startedAt)}
        </h3>
        <p className="text-meta text-muted">{formatStarted(data.startedAt)}</p>
        {data.summary && (
          <>
            <p className="text-body-lg">{data.summary.summary}</p>
            {data.summary.raised.length > 0 && (
              <ul aria-label="Temas" className="flex flex-wrap gap-1.5">
                {data.summary.raised.map((topic) => (
                  <li
                    key={topic}
                    className="rounded-full bg-surface-3 px-2.5 py-0.5 text-meta"
                  >
                    {topic}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </header>

      <div className="rounded-3xl border border-border bg-surface-2 p-5">
        <ol
          aria-label="Transcripción"
          className="space-y-2 text-body-lg leading-relaxed"
        >
          {lines.length === 0 && (
            <li className="text-muted">Este diario no tiene líneas.</li>
          )}
          {lines.map((line) => (
            <EditableLine
              key={line.id}
              line={line}
              editable
              onCorrect={correct}
              onMark={(l) => void edits.toggleMark(l)}
            />
          ))}
        </ol>
        {edits.error && (
          <p role="alert" className="mt-3 text-meta text-danger">
            {edits.error}
          </p>
        )}
      </div>

      <Related id={id} journals={journals} onSelect={onSelect} />
    </article>
  )
}
