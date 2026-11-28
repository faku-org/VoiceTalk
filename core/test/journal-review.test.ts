import { describe, expect, test } from 'bun:test'
import { CallEvents } from '../src/call/events.ts'
import { openDb } from '../src/db/index.ts'
import { createNotesService, fold } from '../src/notes/index.ts'
import { FakeEmbedder } from './helpers.ts'

function setup() {
  const db = openDb(':memory:')
  const embedder = new FakeEmbedder()
  const notes = createNotesService({
    db,
    embedder,
    llm: null,
    events: new CallEvents(),
  })
  return { db, embedder, notes }
}

type Notes = ReturnType<typeof setup>['notes']

function journal(
  notes: Notes,
  id: string,
  startedAt: number,
  lines: string[],
  opts: { title?: string; summary?: string; raised?: string[] } = {},
) {
  notes.sessions.create({ id, startedAt, location: '', source: 'journal' })
  if (opts.title) notes.sessions.setTitle(id, opts.title)
  lines.forEach((text, i) =>
    notes.utterances.add({
      id: `${id}-${i}`,
      sessionId: id,
      speaker: 'user',
      tStart: startedAt + i,
      tEnd: startedAt + i + 1,
      text,
      source: 'stt',
    }),
  )
  if (opts.summary)
    notes.summaries.save({
      sessionId: id,
      summary: opts.summary,
      openQuestions: [],
      raised: opts.raised ?? [],
      visuals: [],
    })
}

describe('correcting and marking lines', () => {
  test('correct keeps what was heard; a second correction keeps the first', () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['Hola Heater'])
    const first = notes.utterances.correct('s1', 's1-0', 'Hola Ether')
    expect(first?.text).toBe('Hola Ether')
    expect(first?.original).toBe('Hola Heater')
    const second = notes.utterances.correct('s1', 's1-0', 'Hola, Ether')
    expect(second?.original).toBe('Hola Heater')
    expect(notes.utterances.list('s1')[0]?.text).toBe('Hola, Ether')
  })

  test('unknown line or another session is a no-op', () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['uno'])
    journal(notes, 's2', 200, ['dos'])
    expect(notes.utterances.correct('s1', 'nope', 'x')).toBeNull()
    expect(notes.utterances.correct('s2', 's1-0', 'x')).toBeNull()
    expect(notes.utterances.list('s1')[0]?.text).toBe('uno')
  })

  test('mark toggles', () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['importante'])
    expect(notes.utterances.mark('s1', 's1-0', true)?.marked).toBe(true)
    expect(notes.utterances.list('s1')[0]?.marked).toBe(true)
    expect(notes.utterances.mark('s1', 's1-0', false)?.marked).toBe(false)
  })

  test('highlight marks a stretch of words, once, and unmarks it', () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['Por ahora no hay nada, por ahora.'])
    const on = notes.utterances.highlight('s1', 's1-0', 'Por ahora', true)
    expect(on?.highlights).toEqual(['Por ahora'])
    // The same words with other case or punctuation are the same stretch.
    const again = notes.utterances.highlight('s1', 's1-0', 'por ahora,', true)
    expect(again?.highlights).toEqual(['por ahora,'])
    const off = notes.utterances.highlight('s1', 's1-0', 'POR AHORA', false)
    expect(off?.highlights).toEqual([])
  })

  test('highlight ignores words that are not in the line, and unknown lines', () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['uno dos tres'])
    expect(
      notes.utterances.highlight('s1', 's1-0', 'cuatro', true)?.highlights,
    ).toEqual([])
    expect(notes.utterances.highlight('s1', 'nope', 'uno', true)).toBeNull()
  })

  test('a correction drops the highlights it rewrote and keeps the others', () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['Pos ahora voy a dormir'])
    notes.utterances.highlight('s1', 's1-0', 'Pos ahora', true)
    notes.utterances.highlight('s1', 's1-0', 'voy a dormir', true)
    const fixed = notes.utterances.correct(
      's1',
      's1-0',
      'Por ahora voy a dormir',
    )
    expect(fixed?.highlights).toEqual(['voy a dormir'])
  })
})

describe('searching journals', () => {
  test('literal search ignores case and accents and shows the line', async () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['Hoy compré un camión de juguete'])
    journal(notes, 's2', 200, ['Nada que ver'])
    const hits = await notes.journal.search('CAMION')
    expect(hits.map((h) => h.session.id)).toEqual(['s1'])
    expect(hits[0]?.literal).toBe(true)
    expect(hits[0]?.snippet).toContain('camión')
  })

  test('finds a title and a summary, and respects the source filter', async () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['x'], { title: 'Viaje a la montaña' })
    journal(notes, 's2', 200, ['y'], { summary: 'Habló del viaje de Ana.' })
    notes.sessions.create({ id: 'c1', startedAt: 300, location: '' })
    notes.utterances.add({
      id: 'c1-0',
      sessionId: 'c1',
      speaker: 'user',
      tStart: 300,
      tEnd: 301,
      text: 'un viaje en llamada',
      source: 'stt',
    })
    const all = await notes.journal.search('viaje')
    expect(all.map((h) => h.session.id).sort()).toEqual(['c1', 's1', 's2'])
    const only = await notes.journal.search('viaje', { source: 'journal' })
    expect(only.map((h) => h.session.id).sort()).toEqual(['s1', 's2'])
  })

  test('semantic search finds a note that shares meaning, not the exact text', async () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['a'])
    journal(notes, 's2', 200, ['b'])
    const [vec] = await new FakeEmbedder().embedDocuments([
      { heading: '', text: 'hermana ana viaje montaña planear fecha' },
    ])
    const note = notes.notes.add({
      sessionId: 's1',
      kind: 'external',
      body: 'hermana ana viaje montaña planear fecha',
      createdAt: 100,
      location: '',
      speakers: ['user'],
      embedding: vec!,
    })
    notes.search.index(note)
    const hits = await notes.journal.search('planear viaje montaña')
    expect(hits[0]?.session.id).toBe('s1')
    expect(hits[0]?.semantic).toBe(true)
    expect(hits[0]?.literal).toBe(false)
  })

  test('empty query finds nothing', async () => {
    const { notes } = setup()
    journal(notes, 's1', 100, ['hola'])
    expect(await notes.journal.search('   ')).toEqual([])
  })
})

describe('linking journals', () => {
  test('manual links are undirected, idempotent and removable', () => {
    const { notes } = setup()
    journal(notes, 'a', 100, ['x'])
    journal(notes, 'b', 200, ['y'])
    notes.links.link('b', 'a', 1)
    notes.links.link('a', 'b', 2)
    expect(notes.links.list('a')).toEqual(['b'])
    expect(notes.links.list('b')).toEqual(['a'])
    notes.links.unlink('b', 'a')
    expect(notes.links.list('a')).toEqual([])
  })

  test('related: manual first, then shared topics; unrelated is left out', async () => {
    const { notes } = setup()
    journal(notes, 'a', 100, ['x'], {
      summary: 'Sobre el viaje.',
      raised: ['Viaje a la montaña', 'Hermana Ana'],
    })
    journal(notes, 'b', 200, ['y'], {
      summary: 'Otra cosa.',
      raised: ['hermana ana'],
    })
    journal(notes, 'c', 300, ['z'], {
      summary: 'Trabajo.',
      raised: ['Oficina'],
    })
    journal(notes, 'd', 400, ['w'], { summary: 'Manual.', raised: [] })
    notes.links.link('a', 'd', 5)
    const related = await notes.journal.related('a')
    expect(related.map((r) => [r.session.id, r.via])).toEqual([
      ['d', 'manual'],
      ['b', 'topic'],
    ])
  })

  test('deleting a session removes its links', () => {
    const { notes } = setup()
    journal(notes, 'a', 100, ['x'])
    journal(notes, 'b', 200, ['y'])
    notes.links.link('a', 'b', 1)
    notes.sessions.delete('b')
    expect(notes.links.list('a')).toEqual([])
  })
})

test('fold removes accents and case', () => {
  expect(fold('Camión Ñandú')).toBe('camion nandu')
})
