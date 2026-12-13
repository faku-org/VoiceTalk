import type { ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { DUR, EASE } from '@/lib/motion'

/**
 * Content that changes with a switch (filter, mode, tab): the old content fades out and the new one rises in,
 * once per `id`. Only opacity under reduced motion. Nothing is delayed: the swap takes ~2 x 120 ms.
 */
export function Swap({
  id,
  children,
  className,
}: {
  id: string
  children: ReactNode
  className?: string
}) {
  const reduced = useReducedMotion()
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={id}
        className={className}
        initial={{ opacity: 0, y: reduced ? 0 : 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: DUR.fast, ease: EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
