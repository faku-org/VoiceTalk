import { describe, expect, test } from 'bun:test'
import { addVocabulary, replaceToken, tokenize } from './text'

describe('tokenize', () => {
  test('keeps punctuation apart from the word', () => {
    expect(tokenize('Hola, Heater.')).toEqual([
      { raw: 'Hola,', lead: '', core: 'Hola', trail: ',' },
      { raw: 'Heater.', lead: '', core: 'Heater', trail: '.' },
    ])
    expect(tokenize('¿Qué?')[0]).toMatchObject({
      lead: '¿',
      core: 'Qué',
      trail: '?',
    })
    expect(tokenize('   ')).toEqual([])
  })
})

describe('replaceToken', () => {
  test('replaces one word and keeps its punctuation', () => {
    expect(replaceToken('Hola Heater, cómo estás', 1, 'Ether')).toBe(
      'Hola Ether, cómo estás',
    )
  })
  test('a replacement can be several words', () => {
    expect(replaceToken('nosé probando', 0, 'no sé')).toBe('no sé probando')
  })
  test('empty removes the word; a bad index changes nothing', () => {
    expect(replaceToken('uno dos tres', 1, '  ')).toBe('uno tres')
    expect(replaceToken('uno dos', 5, 'x')).toBe('uno dos')
  })
})

describe('addVocabulary', () => {
  test('adds a new term with what was heard', () => {
    expect(addVocabulary([], 'Ether', 'Heater')).toEqual([
      { term: 'Ether', misheard: ['Heater'] },
    ])
  })
  test('adds a mis-hearing to an existing term, once', () => {
    const base = [{ term: 'Ether', misheard: ['Heater'] }]
    expect(addVocabulary(base, 'ether', 'eter')[0]?.misheard).toEqual([
      'Heater',
      'eter',
    ])
    expect(addVocabulary(base, 'Ether', 'heater')).toBe(base)
    expect(addVocabulary(base, 'Ether', 'Ether')).toBe(base)
  })
  test('respects the size limit', () => {
    const full = [{ term: 'a', misheard: [] }]
    expect(addVocabulary(full, 'b', 'x', 1)).toBe(full)
  })
})
