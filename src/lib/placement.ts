// Where a popover goes relative to its trigger (Select, ColorPicker). Pure, so it is tested without a DOM.

export const GAP = 4
export const EDGE = 8
export const MAX_LIST = 288

export interface Placement {
  left: number
  width: number
  top?: number
  bottom?: number
  maxHeight: number
}

/** Under the trigger when it fits, above it otherwise; never taller than the room it has. */
export function place(
  rect: { left: number; right: number; top: number; bottom: number },
  viewport: { width: number; height: number },
  contentHeight: number,
): Placement {
  const below = viewport.height - rect.bottom - GAP - EDGE
  const above = rect.top - GAP - EDGE
  const width = rect.right - rect.left
  const left = Math.min(
    Math.max(EDGE, rect.left),
    Math.max(EDGE, viewport.width - width - EDGE),
  )
  const wanted = Math.min(contentHeight, MAX_LIST)
  if (below >= wanted || below >= above) {
    return {
      left,
      width,
      top: rect.bottom + GAP,
      maxHeight: Math.max(96, Math.min(MAX_LIST, below)),
    }
  }
  return {
    left,
    width,
    bottom: viewport.height - rect.top + GAP,
    maxHeight: Math.max(96, Math.min(MAX_LIST, above)),
  }
}
