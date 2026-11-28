import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { useReducedMotion } from 'motion/react'
import { shapeLevel } from '@/features/call/ether-state'
import type { CallLevels } from '@/features/call/use-call'
import { MURMUR, columnHeights } from './mound'

export interface MoundHandle {
  /** Sends pieces up from the mound to these points (card coordinates, px): a new line forming. */
  burst(points: ReadonlyArray<{ x: number; y: number }>): void
}

interface Piece {
  x: number
  y: number
  fromX: number
  fromY: number
  toX?: number
  toY?: number
  vy: number
  age: number
  life: number
}

const PITCH = 7
const DOT = 1.7
const MAX_PIECES = 160
const FLIGHT_S = 0.55

const easeOut = (p: number) => 1 - (1 - p) ** 3

/**
 * The dictation effect: a light that rises from the card's bottom edge as a mound of dots, breathes with your
 * voice, and sends pieces up that settle into the words as they appear. It reads the mic level each frame and
 * draws on a canvas laid over the card (never over the text's clicks). Under reduced motion it is one still mound.
 */
export function VoiceMound({
  levels,
  listening,
  ref,
}: {
  levels: CallLevels
  listening: boolean
  ref?: Ref<MoundHandle>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pieces = useRef<Piece[]>([])
  const bursts = useRef<Array<{ x: number; y: number }>>([])
  const reduced = useReducedMotion()
  const listeningRef = useRef(listening)

  useEffect(() => {
    listeningRef.current = listening
  })

  useImperativeHandle(ref, () => ({
    burst(points) {
      if (!reduced) bursts.current.push(...points.slice(0, 60))
    },
  }))

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    let width = 0
    let height = 0
    let color = '#888'
    let smooth = 0
    let last = performance.now()
    let frame = 0

    const resize = () => {
      const box = el.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      width = box.width
      height = box.height
      el.width = Math.max(1, Math.round(width * dpr))
      el.height = Math.max(1, Math.round(height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      color = getComputedStyle(el).getPropertyValue('--accent').trim() || '#888'
    }

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = now / 1000
      const on = listeningRef.current
      // Rise fast, fall slowly: it breathes with the voice instead of flickering.
      const target = on ? shapeLevel(levels.mic()) : 0
      smooth += (target - smooth) * (target > smooth ? 0.4 : 0.08)

      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = color
      const span = width * MURMUR.width
      const cols = Math.max(1, Math.floor(span / PITCH))
      const x0 = (width - span) / 2 + PITCH / 2
      const heights = columnHeights(cols, reduced ? (on ? 0.25 : 0) : smooth, t)
      const base = on ? 1 : 0.35
      for (let i = 0; i < cols; i++) {
        const h = heights[i]!
        const dots = Math.max(1, Math.floor(h / PITCH))
        for (let k = 0; k < dots; k++) {
          // Brightest at the base, fading toward the crest.
          ctx.globalAlpha = base * (0.85 - 0.7 * (k / dots))
          ctx.beginPath()
          ctx.arc(x0 + i * PITCH, height - 3 - k * PITCH, DOT, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      if (!reduced) {
        const list = pieces.current
        // Loose pieces drift up while you speak.
        if (smooth > 0.15 && list.length < MAX_PIECES) {
          const n = Math.round(smooth * 60 * dt + Math.random())
          for (let s = 0; s < n; s++) {
            const i = Math.floor(cols / 2 + (Math.random() - 0.5) * cols * 0.5)
            const x = x0 + i * PITCH
            const y = height - 3 - (heights[i] ?? 0)
            list.push({
              x,
              y,
              fromX: x,
              fromY: y,
              vy: -(30 + Math.random() * 50),
              age: 0,
              life: 0.8 + Math.random() * 0.7,
            })
          }
        }
        // A new line: pieces leave the crest and settle where its words are.
        for (const point of bursts.current.splice(0)) {
          if (list.length >= MAX_PIECES) break
          const fromX = width / 2 + (Math.random() - 0.5) * span * 0.4
          const fromY = height - 3 - Math.max(...heights)
          list.push({
            x: fromX,
            y: fromY,
            fromX,
            fromY,
            toX: point.x,
            toY: point.y,
            vy: 0,
            age: 0,
            life: FLIGHT_S + 0.25,
          })
        }
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i]!
          p.age += dt
          if (p.age >= p.life) {
            list.splice(i, 1)
            continue
          }
          if (p.toX !== undefined && p.toY !== undefined) {
            const e = easeOut(Math.min(1, p.age / FLIGHT_S))
            p.x = p.fromX + (p.toX - p.fromX) * e
            p.y = p.fromY + (p.toY - p.fromY) * e
            ctx.globalAlpha =
              p.age < FLIGHT_S ? 0.9 : 0.9 * (1 - (p.age - FLIGHT_S) / 0.25)
          } else {
            p.y += p.vy * dt
            ctx.globalAlpha = 0.8 * (1 - p.age / p.life)
          }
          ctx.beginPath()
          ctx.arc(p.x, p.y, DOT * 0.9, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
      if (!reduced) frame = requestAnimationFrame(draw)
    }

    resize()
    const observer = new ResizeObserver(() => {
      resize()
      if (reduced) draw(performance.now())
    })
    observer.observe(el)
    if (reduced) draw(performance.now())
    else frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [levels, reduced, listening])

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
    />
  )
}
