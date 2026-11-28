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

  // Hold and drag her anywhere on the screen except over the sidebar and the title bar. She stays where dropped.
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const slot = useRef<HTMLDivElement>(null)
  const press = useRef<{
    x: number
    y: number
    from: { x: number; y: number }
    moved: boolean
  } | null>(null)
  const dragged = useRef(false)

  const clampOffset = (want: { x: number; y: number }) => {
    const box = slot.current?.getBoundingClientRect()
    if (!box) return want
    const nav = document.querySelector('nav')?.getBoundingClientRect()
    const home = { left: box.left - offset.x, top: box.top - offset.y }
    const min = {
      x: (nav?.right ?? 0) - home.left,
      y: (nav?.top ?? 0) - home.top,
    }
    const max = {
      x: window.innerWidth - box.width - home.left,
      y: window.innerHeight - box.height - home.top,
    }
    return {
      x: Math.min(Math.max(want.x, min.x), Math.max(min.x, max.x)),
      y: Math.min(Math.max(want.y, min.y), Math.max(min.y, max.y)),
    }
  }

  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    press.current = { x: e.clientX, y: e.clientY, from: offset, moved: false }
    dragged.current = false
  }
  const onMove = (e: ReactPointerEvent) => {
    const p = press.current
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (!p.moved && Math.hypot(dx, dy) < DRAG_SLOP) return
    if (!p.moved) {
      p.moved = true
      dragged.current = true
      setDragging(true)
    }
    setOffset(clampOffset({ x: p.from.x + dx, y: p.from.y + dy }))
  }
  const onUp = () => {
    press.current = null
    setDragging(false)
  }

  // A resize or a collapsing sidebar can leave her out of bounds: pull her back in.
  useEffect(() => {
    const back = () => setOffset((o) => clampOffset(o))
    window.addEventListener('resize', back)
    return () => window.removeEventListener('resize', back)
  })

  return (
    <div
      ref={slot}
      className={`relative shrink-0 ${dragging ? 'z-40' : ''}`}
      style={{
        width: stage,
        height: stage,
        transform: `translate(${offset.x}px, ${offset.y}px)`,
      }}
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
