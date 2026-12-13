import { describe, expect, test } from 'bun:test'
import {
  addVocabulary,
  highlightedWords,
  rangeText,
  replaceRange,
  replaceToken,
  tokenize,
} from './text'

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

describe('replaceRange', () => {
  test('replaces several words at once and keeps the outer punctuation', () => {
    expect(replaceRange('Pos ahora, voy a dormir', 0, 1, 'Por ahora')).toBe(
      'Por ahora, voy a dormir',
    )
  })
  test('works with the ends in either order and removes on empty', () => {
    expect(replaceRange('uno dos tres cuatro', 2, 1, 'x')).toBe('uno x cuatro')
    expect(replaceRange('uno dos tres', 0, 1, '')).toBe('tres')
    expect(replaceRange('uno dos', 4, 5, 'x')).toBe('uno dos')
  })
})

describe('rangeText', () => {
  test('gives the words as written, without the outer punctuation', () => {
    expect(rangeText('¿Qué dices, hoy?', 0, 2)).toBe('Qué dices, hoy')
    expect(rangeText('Hola Ether.', 1, 1)).toBe('Ether')
    expect(rangeText('uno', 3, 4)).toBe('')
  })
})

describe('highlightedWords', () => {
  test('covers the words of each snippet, ignoring case and punctuation', () => {
    const set = highlightedWords('Por ahora, no hay nada. Por ahora.', [
      'por ahora',
    ])
    expect([...set].sort()).toEqual([0, 1, 5, 6])
  })
  test('a snippet that is not in the text covers nothing', () => {
    expect(highlightedWords('uno dos', ['tres']).size).toBe(0)
    expect(highlightedWords('uno dos', ['  ']).size).toBe(0)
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
