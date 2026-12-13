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

    let left
    if (side === 'right') {
      left = cluster.right + gap
    } else if (side === 'left') {
      left = cluster.left - gap - w
    } else {
      left = clamp(x - w / 2, view.left, view.right - w)
    }

    let top
    if (side === 'above') {
      top = cluster.top - gap - h
    } else if (side === 'below') {
      top = cluster.bottom + gap
    } else {
      top = clamp(y - h / 2, view.top, view.bottom - h)
    }

    const cornerX = Math.min(gap, w / 2)
    const cornerY = Math.min(gap, h / 2)

    let tipX
    if (side === 'left') {
      tipX = w
    } else if (side === 'right') {
      tipX = 0
    } else {
      tipX = clamp(x - left, cornerX, w - cornerX)
    }

    let tipY
    if (side === 'above') {
      tipY = h
    } else if (side === 'below') {
      tipY = 0
    } else {
      tipY = clamp(y - top, cornerY, h - cornerY)
    }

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
