import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  expandPath,
  parseAttachments,
  pathsIn,
  resolveAttachments,
} from '../src/chat/attachments.ts'
import { frameUserMessage } from '../src/chat/context.ts'

const root = mkdtempSync(join(tmpdir(), 'vt-att-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
writeFileSync(join(root, 'notas.md'), '# Notas\nhola')
writeFileSync(join(root, 'foto.png'), Buffer.from([0x89, 0x50, 0, 0]))
mkdirSync(join(root, 'sub'))
writeFileSync(join(root, 'sub', 'a.ts'), 'export const a = 1')

const deps = {
  session: (id: string) =>
    id === 's1'
      ? { title: 'Viaje', text: 'Usuario: vamos a la montaña' }
      : null,
  home: root,
}

describe('parseAttachments', () => {
  test('accepts sessions and paths, rejects the rest', () => {
    expect(
      parseAttachments([
        { kind: 'session', id: 's1' },
        { kind: 'path', path: ' C:\\x ' },
      ]),
    ).toEqual([
      { kind: 'session', id: 's1' },
      { kind: 'path', path: 'C:\\x' },
    ])
    expect(parseAttachments(undefined)).toEqual([])
    expect(parseAttachments([{ kind: 'url', href: 'x' }])).toBeNull()
    expect(parseAttachments('x')).toBeNull()
    expect(
      parseAttachments(Array(9).fill({ kind: 'session', id: 'a' })),
    ).toBeNull()
  })
})

describe('pathsIn', () => {
  test('finds <path> tokens that look like paths, once', () => {
    expect(
      pathsIn(
        'mirá <C:\\Proyectos\\app> y <~/docs> y <./x> y <~/docs> y <html> y <b>',
      ),
    ).toEqual(['C:\\Proyectos\\app', '~/docs', './x'])
  })
})

describe('resolveAttachments', () => {
  test('reads a text file, names a binary one, lists a folder with its first text files', () => {
    const blocks = resolveAttachments(
      [
        { kind: 'path', path: join(root, 'notas.md') },
        { kind: 'path', path: join(root, 'foto.png') },
        { kind: 'path', path: root },
      ],
      '',
      deps,
    )
    expect(blocks[0]).toContain('# Notas')
    expect(blocks[1]).toContain('no es texto')
    expect(blocks[2]).toContain('(carpeta)')
    expect(blocks[2]).toContain('sub/')
    expect(blocks[2]).toContain('notas.md:')
  })

  test('a <path> in the text is attached without the clip, once', () => {
    const p = join(root, 'notas.md')
    const blocks = resolveAttachments(
      [{ kind: 'path', path: p }],
      `leé <${p}>`,
      deps,
    )
    expect(blocks).toHaveLength(1)
  })

  test('~ is the home folder; missing things say so', () => {
    expect(expandPath('~/notas.md', root)).toBe(join(root, 'notas.md'))
    const blocks = resolveAttachments(
      [
        { kind: 'path', path: '~/nada.txt' },
        { kind: 'session', id: 'zz' },
      ],
      '',
      deps,
    )
    expect(blocks[0]).toContain('no existe')
    expect(blocks[1]).toContain('ya no existe')
  })

  test('a conversation is attached with its title', () => {
    const [block] = resolveAttachments(
      [{ kind: 'session', id: 's1' }],
      '',
      deps,
    )
    expect(block).toContain('«Viaje»')
    expect(block).toContain('vamos a la montaña')
  })
})

test('attachments frame the user turn before the text', () => {
  const framed = frameUserMessage({
    text: 'resumí',
    replyTo: null,
    quote: null,
    attached: ['Adjunto A'],
  })
  expect(framed).toBe('Adjunto A\n\nresumí')
})
