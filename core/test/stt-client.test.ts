import { describe, expect, test } from 'bun:test'
import { parseSttEvent } from '../src/call/stt-client.ts'

describe('parseSttEvent', () => {
  test('partial carries the speech so far', () => {
    expect(parseSttEvent('{"type":"partial","text":"hoy salí"}')).toEqual({
      type: 'partial',
      text: 'hoy salí',
    })
    expect(parseSttEvent('{"type":"partial"}')).toBeNull()
  })
})
