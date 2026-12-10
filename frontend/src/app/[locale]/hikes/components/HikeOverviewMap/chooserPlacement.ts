import type { Bounds } from './clusters'

type Side = 'above' | 'below' | 'left' | 'right'

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max))
}

export function chooserPlacement(
  view: Bounds,
  cluster: Bounds,
  width: number,
  height: number,
  gap: number,
) {
  const x = (cluster.left + cluster.right) / 2
  const y = (cluster.top + cluster.bottom) / 2
  const maxWidth = Math.min(width, view.right - view.left)
  const maxHeight = Math.min(height, view.bottom - view.top)
  const spaces: [Side, number, number][] = [
    ['above', maxWidth, cluster.top - view.top - gap],
    ['below', maxWidth, view.bottom - cluster.bottom - gap],
    ['right', view.right - cluster.right - gap, maxHeight],
    ['left', cluster.left - view.left - gap, maxHeight],
  ]
  const placements = spaces.flatMap(([side, spaceWidth, spaceHeight]) => {
    const w = Math.min(maxWidth, spaceWidth)
    const h = Math.min(maxHeight, spaceHeight)
    if (w < maxWidth * 0.6 || h < Math.min(maxHeight, gap * 5)) {
      return []
    }
    const left =
      side === 'right'
        ? cluster.right + gap
        : side === 'left'
          ? cluster.left - gap - w
          : clamp(x - w / 2, view.left, view.right - w)
    const top =
      side === 'above'
        ? cluster.top - gap - h
        : side === 'below'
          ? cluster.bottom + gap
          : clamp(y - h / 2, view.top, view.bottom - h)
    const cornerX = Math.min(gap, w / 2)
    const cornerY = Math.min(gap, h / 2)
    const tipX = side === 'left' ? w : side === 'right' ? 0 : clamp(x - left, cornerX, w - cornerX)
    const tipY = side === 'above' ? h : side === 'below' ? 0 : clamp(y - top, cornerY, h - cornerY)
    return [
      {
        side,
        left,
        top,
        width: w,
        height: h,
        tipX,
        tipY,
        angle: Math.atan2(y - top - tipY, x - left - tipX),
        area: w * h,
      },
    ]
  })
  return placements.sort((a, b) => b.area - a.area).at(0)
}
