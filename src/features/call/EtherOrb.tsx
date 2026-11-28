import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  EtherStage,
  createEther,
  react,
  setMood,
  setState,
  type Ether,
} from '@wefaber/orb/rig'
import {
  GAZE_IDLE_MS,
  clickReaction,
  etherLabel,
  gazeToward,
  reactionFor,
  routeLevels,
  type ClickReaction,
  type Gaze,
  type EtherMood,
  type EtherState,
  type ReactionContext,
} from './ether-state'
import type { CallLevels, CallPhase } from './use-call'

// The body is `size` px wide. The ring reaches ~2.5 body radii (radius up to 1.9 + pulse, voice and joy + sway),
// so the canvas is 2.6 radii wide per side; a smaller one cut the ring off during the big reactions.
const CANVAS_PER_BODY = 2.6
// Footprint in the layout, as a share of the body: the canvas overflows it, centred, and never takes space.
const STAGE_PER_BODY = 1.6
// Pointer travel before a press becomes a drag (a plain click still pokes her).
const DRAG_SLOP = 6
// Spring of the drag (stiffness, damping ratio): soft enough to feel weight, quick enough not to lag the hand.
const SPRING_K = 140
const SPRING_ZETA = 0.72
const reducedMotion = () =>
  typeof matchMedia === 'function' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches
// Listening keeps this much of the bands even in silence.
const LISTEN_FLOOR = 0.25

export interface EtherOrbProps {
  state: EtherState
  /** Call phase, only to time the one-shot reactions. */
  phase: CallPhase
  /** Written state ("Escuchando"); the canvas label becomes "Ether: escuchando". */
  word: string
  /** Stage side in CSS px (240 in the side column, 120 on narrow windows). */
  stage: number
  /** Mic and playback loudness, read every frame. Omit for a silent Ether. */
  levels?: CallLevels
  /** Lasting mood, set on topic changes only. Neutral by default and after the call. */
  mood?: EtherMood
}

/**
 * Ether on the call screen: one instance, `awake`, fixed in place, no sound. The call owns her state; the host
 * feeds voice each frame. Reduced motion is handled by `EtherStage`. Never a loading indicator.
 */
export function EtherOrb({
  state,
  phase,
  word,
  stage,
  levels,
  mood = 'neutral',
}: EtherOrbProps) {
  // Created once: motion.x / motion.y stay at their centred defaults, so she never moves while the user reads.
  const [ether] = useState(() => createEther({ mode: 'awake', state }))
  const stateRef = useRef(state)
  const levelsRef = useRef(levels)
  const prev = useRef<ReactionContext>({ phase, state })
  const host = useRef<HTMLButtonElement>(null)
  // Where her eyes point: the cursor, until it rests. Null = straight ahead.
  const gaze = useRef<Gaze | null>(null)
  const lastClick = useRef<ClickReaction | null>(null)

  useEffect(() => {
    let rest = 0
    const onMove = (event: PointerEvent) => {
      const box = host.current?.getBoundingClientRect()
      if (!box) return
      gaze.current = gazeToward(
        { x: event.clientX, y: event.clientY },
        { x: box.left + box.width / 2, y: box.top + box.height / 2 },
      )
      window.clearTimeout(rest)
      rest = window.setTimeout(() => (gaze.current = null), GAZE_IDLE_MS)
    }
    const onLeave = () => (gaze.current = null)
    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      window.clearTimeout(rest)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  const poke = () => {
    const next = clickReaction(lastClick.current, Math.random())
    lastClick.current = next
    react(ether, next)
  }

  useEffect(() => {
    levelsRef.current = levels
  })

  useEffect(() => {
    stateRef.current = state
    setState(ether, state)
    const next = { phase, state }
    const reaction = reactionFor(prev.current, next)
    if (reaction) react(ether, reaction)
    prev.current = next
  }, [ether, state, phase])

  useEffect(() => {
    setMood(ether, mood, 1)
  }, [ether, mood])

  // Per frame, before drawing: route the right level to the right channel.
  const feed = (e: Ether) => {
    const src = levelsRef.current
    const { listen, speak } = routeLevels(
      stateRef.current,
      src?.mic() ?? 0,
      src?.playback() ?? 0,
    )
    // `setState` owns body.listen (0.7 while listening, reset otherwise): only ride it while she listens, and
    // never let the bands go slack between words. body.speak is ours alone, so it is always written.
    if (stateRef.current === 'listening')
      e.target.body.listen = Math.max(LISTEN_FLOOR, listen)
    e.target.body.speak = speak
    // The eyes follow the cursor. Left alone (null) they keep the rig's own idle look.
    const look = gaze.current
    if (look) {
      e.target.eyes.gazeX = look.x
      e.target.eyes.gazeY = look.y
    } else {
      e.target.eyes.gazeX = e.base.eyes.gazeX
      e.target.eyes.gazeY = e.base.eyes.gazeY
    }
  }

  const size = Math.round(stage / STAGE_PER_BODY)
  const canvas = Math.round(size * CANVAS_PER_BODY)

  // Hold and drag her anywhere on screen except over the sidebar and the title bar. She is on a spring: the
  // body trails the pointer with damping, the ring is flung behind it (the rig's own ring sway), and on release
  // she flies back to her place and settles.
  const [dragging, setDragging] = useState(false)
  const slot = useRef<HTMLDivElement>(null)
  const phys = useRef({ x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, raf: 0, t: 0 })
  const press = useRef<{
    x: number
    y: number
    from: { x: number; y: number }
    min: { x: number; y: number }
    max: { x: number; y: number }
    moved: boolean
  } | null>(null)
  const dragged = useRef(false)

  const step = (now: number) => {
    const p = phys.current
    const dt = Math.min(0.032, (now - p.t) / 1000 || 0.016)
    p.t = now
    const before = { x: p.x, y: p.y }
    // Damped spring (damping ratio ~0.7): follows the target, overshoots a touch on the way home.
    const k = SPRING_K
    const c = 2 * SPRING_ZETA * Math.sqrt(k)
    for (const axis of ['x', 'y'] as const) {
      const v = axis === 'x' ? 'vx' : 'vy'
      const t = axis === 'x' ? 'tx' : 'ty'
      p[v] += (k * (p[t] - p[axis]) - c * p[v]) * dt
      p[axis] += p[v] * dt
    }
    const el = slot.current
    if (el) el.style.transform = `translate(${p.x}px, ${p.y}px)`
    // The ring keeps its momentum: tell the rig the body moved (it expects body radii; y grows downwards).
    const R = size / 2
    const follow = ether.out.ring.follow
    ether.ringLag.x -= ((p.x - before.x) / R) * follow
    ether.ringLag.y -= ((p.y - before.y) / R) * follow
    const at = Math.hypot(p.tx - p.x, p.ty - p.y)
    const speed = Math.hypot(p.vx, p.vy)
    if (press.current || at > 0.3 || speed > 3) {
      p.raf = requestAnimationFrame(step)
    } else {
      p.x = p.tx
      p.y = p.ty
      p.vx = p.vy = 0
      if (el)
        el.style.transform = p.x || p.y ? `translate(${p.x}px, ${p.y}px)` : ''
      p.raf = 0
    }
  }
  const run = () => {
    const p = phys.current
    if (p.raf) return
    p.t = performance.now()
    p.raf = requestAnimationFrame(step)
  }
  useEffect(() => {
    const p = phys.current
    return () => cancelAnimationFrame(p.raf)
  }, [])

  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    const box = slot.current?.getBoundingClientRect()
    if (!box) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = phys.current
    const nav = document.querySelector('nav')?.getBoundingClientRect()
    const home = { left: box.left - p.x, top: box.top - p.y }
    press.current = {
      x: e.clientX,
      y: e.clientY,
      from: { x: p.x, y: p.y },
      min: { x: (nav?.right ?? 0) - home.left, y: (nav?.top ?? 0) - home.top },
      max: {
        x: window.innerWidth - box.width - home.left,
        y: window.innerHeight - box.height - home.top,
      },
      moved: false,
    }
    dragged.current = false
  }
  const onMove = (e: ReactPointerEvent) => {
    const d = press.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < DRAG_SLOP) return
    if (!d.moved) {
      d.moved = true
      dragged.current = true
      setDragging(true)
    }
    const p = phys.current
    p.tx = Math.min(
      Math.max(d.from.x + dx, d.min.x),
      Math.max(d.min.x, d.max.x),
    )
    p.ty = Math.min(
      Math.max(d.from.y + dy, d.min.y),
      Math.max(d.min.y, d.max.y),
    )
    run()
  }
  const onUp = () => {
    if (!press.current) return
    press.current = null
    setDragging(false)
    const p = phys.current
    p.tx = 0
    p.ty = 0
    if (reducedMotion()) {
      p.x = p.y = p.vx = p.vy = 0
      if (slot.current) slot.current.style.transform = ''
    } else run()
  }

  return (
    <div
      ref={slot}
      className={`relative shrink-0 ${dragging ? 'z-40' : ''}`}
      style={{ width: stage, height: stage }}
    >
      <button
        ref={host}
        type="button"
        onClick={() => {
          if (dragged.current) dragged.current = false
          else poke()
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        title="Tocar a Ether, o mantené apretado para moverla"
        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          dragging ? 'cursor-grabbing' : 'cursor-pointer'
        }`}
      >
        <EtherStage
          ether={ether}
          width={canvas}
          height={canvas}
          size={size}
          onFrame={feed}
          label={etherLabel(word)}
        />
      </button>
    </div>
  )
}
