import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle, Search, X } from 'lucide-react'
import { SectionTitle, SubTabs, inputClass } from '@/app/ui'
import { formatDuration, sessionLabel } from '@/features/sessions/format'
import {
  fetchJournals,
  searchJournals,
  type JournalRow,
  type SearchHit,
} from './api'
import { JournalDetail } from './JournalDetail'
import { groupByDay, groupByTopic, type Group } from './group'

type Grouping = 'day' | 'topic'

const GROUPINGS: ReadonlyArray<{ id: Grouping; label: string }> = [
  { id: 'day', label: 'Por día' },
  { id: 'topic', label: 'Por tema' },
]

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

const TIME = new Intl.DateTimeFormat('es', { timeStyle: 'short' })

function time(ms: number): string {
  return TIME.format(new Date(ms))
}

function Row({
  row,
  selected,
  onSelect,
}: {
  row: JournalRow
  selected: boolean
  onSelect: () => void
}) {
  const duration = formatDuration(row.startedAt, row.endedAt)
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={`w-full rounded-control border px-3 py-2.5 text-left transition-colors duration-(--dur-fast) ${focusRing} ${
          selected
            ? 'border-accent bg-surface-2'
            : 'border-border bg-surface hover:bg-surface-2'
        }`}
      >
        <span className="block truncate text-body-lg font-medium">
          {sessionLabel(row.title, row.startedAt)}
        </span>
        <span className="mt-0.5 block truncate text-meta text-muted">
          {time(row.startedAt)}
          {duration ? ` · ${duration}` : ''}
          {row.summary ? ` · ${row.summary.summary}` : ''}
        </span>
      </button>
    </li>
  )
}

function Groups({
  groups,
  selectedId,
  onSelect,
}: {
  groups: Group[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <section key={group.key || 'none'} aria-label={group.label}>
          <h3 className="mb-2 flex items-baseline gap-2 text-meta font-medium text-muted">
            {group.label}
            <span className="tabular-nums">{group.rows.length}</span>
          </h3>
          <ul className="space-y-1.5">
            {group.rows.map((row) => (
              <Row
                key={row.id}
                row={row}
                selected={row.id === selectedId}
                onSelect={() => onSelect(row.id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Results({
  hits,
  query,
  selectedId,
  onSelect,
}: {
  hits: SearchHit[]
  query: string
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  if (hits.length === 0)
    return (
      <p role="status" className="text-meta text-muted">
        Nada coincide con «{query}». Prueba con otras palabras: también busca
        por significado.
      </p>
    )
  return (
    <ul aria-label="Resultados" className="space-y-1.5">
      {hits.map((hit) => (
        <li key={hit.session.id}>
          <button
            type="button"
            onClick={() => onSelect(hit.session.id)}
            aria-current={hit.session.id === selectedId ? 'true' : undefined}
            className={`w-full rounded-control border px-3 py-2.5 text-left transition-colors duration-(--dur-fast) ${focusRing} ${
              hit.session.id === selectedId
                ? 'border-accent bg-surface-2'
                : 'border-border bg-surface hover:bg-surface-2'
            }`}
          >
            <span className="block truncate text-body-lg font-medium">
              {sessionLabel(hit.session.title, hit.session.startedAt)}
            </span>
            <span className="mt-0.5 line-clamp-2 text-meta text-muted">
              {hit.snippet}
            </span>
            <span className="mt-1 flex gap-1.5 text-meta">
              {hit.literal && (
                <span className="rounded-full bg-surface-3 px-2 py-0.5">
                  Texto
                </span>
              )}
              {hit.semantic && (
                <span className="rounded-full bg-accent/10 px-2 py-0.5 text-accent">
                  Significado
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Searches after a short pause in typing; an older answer never replaces a newer one. */
function useSearch(query: string) {
  const q = query.trim()
  // The answer remembers which query it belongs to, so a stale one is simply not shown.
  const [answer, setAnswer] = useState<{
    q: string
    hits: SearchHit[] | null
    error: string | null
  } | null>(null)

  useEffect(() => {
    if (!q) return
    let live = true
    const timer = setTimeout(() => {
      searchJournals(q)
        .then((hits) => live && setAnswer({ q, hits, error: null }))
        .catch(
          () =>
            live && setAnswer({ q, hits: null, error: 'No se pudo buscar.' }),
        )
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q])

  const current = q && answer?.q === q ? answer : null
  return {
    hits: current?.hits ?? null,
    busy: q !== '' && current === null,
    error: current?.error ?? null,
  }
}

/** The library of journals: by day or by topic, a search over all of them, and each one open for review. */
export function JournalsScreen() {
  const [rows, setRows] = useState<JournalRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [grouping, setGrouping] = useState<Grouping>('day')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const search = useSearch(query)

  useEffect(() => {
    let live = true
    fetchJournals()
      .then((list) => live && setRows(list))
      .catch(() => live && setError('No se pudieron cargar los diarios.'))
    return () => {
      live = false
    }
  }, [])

  const groups = useMemo(
    () =>
      rows ? (grouping === 'day' ? groupByDay(rows) : groupByTopic(rows)) : [],
    [rows, grouping],
  )
  const searching = query.trim() !== ''

  return (
    <section aria-labelledby="journals-title" className="mt-10 space-y-5">
      <div id="journals-title">
        <SectionTitle
          title="Diarios"
          description="Todo lo que dijiste, por día o por tema. Busca por palabras exactas o por lo que significan."
        />
      </div>

      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar en todos los diarios"
          aria-label="Buscar en todos los diarios"
          className={`${inputClass} pr-10 pl-9 [&::-webkit-search-cancel-button]:appearance-none`}
        />
        {searching && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Borrar la búsqueda"
            className={`absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted hover:text-text ${focusRing}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="min-w-0">
          {!searching && (
            <SubTabs
              items={GROUPINGS}
              value={grouping}
              onChange={setGrouping}
              label="Agrupar diarios"
              idPrefix="journals-group"
            />
          )}
        </div>
        <div className="hidden lg:block" aria-hidden="true" />
        <div className="min-w-0">
          <div id="journals-group-panel" role="tabpanel">
            {error && (
              <p role="alert" className="text-meta text-danger">
                {error}
              </p>
            )}
            {searching ? (
              search.error ? (
                <p role="alert" className="text-meta text-danger">
                  {search.error}
                </p>
              ) : search.hits === null || search.busy ? (
                <p
                  role="status"
                  className="flex items-center gap-2 text-meta text-muted"
                >
                  <LoaderCircle
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  Buscando
                </p>
              ) : (
                <Results
                  hits={search.hits}
                  query={query.trim()}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                />
              )
            ) : rows === null && !error ? (
              <p role="status" className="text-meta text-muted">
                Cargando…
              </p>
            ) : rows && rows.length === 0 ? (
              <p className="text-meta text-muted">
                Todavía no hay diarios. Empieza uno desde Llamada, en modo
                Diario.
              </p>
            ) : (
              <Groups
                groups={groups}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            )}
          </div>
        </div>

        <div className="min-w-0">
          {selectedId ? (
            <JournalDetail
              key={selectedId}
              id={selectedId}
              journals={rows ?? []}
              onSelect={setSelectedId}
            />
          ) : (
            <p className="rounded-3xl border border-dashed border-border p-6 text-meta text-muted">
              Elige un diario para leerlo, corregirlo y ver con cuáles se
              relaciona.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
