import { describe, expect, test } from 'bun:test'
import { createAutosaver, type Timers } from './autosave'

/** Manual clock: `tick(ms)` runs what is due. */
function clock() {
  let now = 0
  let next = 1
  const jobs = new Map<number, { at: number; fn: () => void }>()
  const timers: Timers = {
    set: (fn, ms) => {
      const id = next++
      jobs.set(id, { at: now + ms, fn })
      return id
    },
    clear: (h) => void jobs.delete(h as number),
  }
  return {
    timers,
    tick(ms: number) {
      now += ms
      for (const [id, job] of [...jobs]) {
        if (job.at <= now) {
          jobs.delete(id)
          job.fn()
        }
      }
    },
  }
}

function setup(initial = 'a') {
  const c = clock()
  let saves = 0
  const saver = createAutosaver({
    initial,
    delay: 500,
    timers: c.timers,
    save: () => void saves++,
  })
  return { c, saver, saves: () => saves }
}

describe('createAutosaver', () => {
  test('saves once, after the quiet time', () => {
    const { c, saver, saves } = setup()
    saver.schedule('b')
    c.tick(499)
    expect(saves()).toBe(0)
    c.tick(1)
    expect(saves()).toBe(1)
  })

  test('every change restarts the wait: a burst is one save', () => {
    const { c, saver, saves } = setup()
    saver.schedule('b')
    c.tick(300)
    saver.schedule('bc')
    c.tick(300)
    saver.schedule('bcd')
    c.tick(499)
    expect(saves()).toBe(0)
    c.tick(1)
    expect(saves()).toBe(1)
  })

  test('going back to what is already saved cancels the save', () => {
    const { c, saver, saves } = setup('a')
    saver.schedule('b')
    c.tick(200)
    saver.schedule('a')
    c.tick(1000)
    expect(saves()).toBe(0)
  })

  test('an unchanged snapshot never saves; a saved one is not saved again', () => {
    const { c, saver, saves } = setup('a')
    saver.schedule('a')
    c.tick(1000)
    expect(saves()).toBe(0)
    saver.schedule('b')
    c.tick(500)
    saver.schedule('b')
    c.tick(1000)
    expect(saves()).toBe(1)
  })

  test('cancel drops the pending save (invalid values are never saved)', () => {
    const { c, saver, saves } = setup()
    saver.schedule('b')
    saver.cancel()
    c.tick(1000)
    expect(saves()).toBe(0)
    expect(saver.waiting).toBe(false)
  })

  test('flush saves at once and only when something waits', () => {
    const { c, saver, saves } = setup()
    saver.flush()
    expect(saves()).toBe(0)
    saver.schedule('b')
    saver.flush()
    expect(saves()).toBe(1)
    c.tick(1000)
    expect(saves()).toBe(1)
  })

  test('markSaved (the Save button) replaces the pending save', () => {
    const { c, saver, saves } = setup()
    saver.schedule('b')
    saver.markSaved('b')
    c.tick(1000)
    expect(saves()).toBe(0)
    saver.schedule('b')
    c.tick(1000)
    expect(saves()).toBe(0)
  })
})
