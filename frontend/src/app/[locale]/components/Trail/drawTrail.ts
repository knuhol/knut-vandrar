const DASH_BEAT_MS = 36
const MAX_VISIBLE_DRAW_MS = 1800
const OPEN_MASK = 'center -8px'

function dashBounds(path: SVGPathElement) {
  const style = getComputedStyle(path)
  const [dash, gap] = style.strokeDasharray.split(',').map((part) => Number.parseFloat(part))
  const matrix = path.getScreenCTM()
  if (!matrix || !(dash > 0) || !(gap >= 0)) {
    return []
  }

  const length = path.getTotalLength()
  const period = dash + gap
  const offset = Number.parseFloat(style.strokeDashoffset) % period
  const strokeRadius = Number.parseFloat(style.strokeWidth) / 2
  const dashes = []
  for (let distance = -offset - period; distance < length; distance += period) {
    const start = Math.max(0, distance)
    const end = Math.min(length, distance + dash)
    if (end <= start) {
      continue
    }

    const first = path.getPointAtLength(start).matrixTransform(matrix)
    const last = path.getPointAtLength(end).matrixTransform(matrix)
    dashes.push({
      left: Math.min(first.x, last.x) - strokeRadius,
      right: Math.max(first.x, last.x) + strokeRadius,
      top: Math.min(first.y, last.y) - strokeRadius,
      bottom: Math.max(first.y, last.y) + strokeRadius,
    })
  }

  return dashes
}

function trailFrames(start: number, edges: number[], maskAt: (edge: number) => string) {
  const frames: Keyframe[] = [{ maskPosition: maskAt(start), offset: 0, easing: 'ease-out' }]
  let head = start
  for (const [index, edge] of edges.entries()) {
    // Let each dash settle before the next one begins.
    head = Math.max(head, edge)
    frames.push(
      { maskPosition: maskAt(head), offset: (index + 0.72) / edges.length },
      { maskPosition: maskAt(head), offset: (index + 1) / edges.length, easing: 'ease-out' },
    )
  }

  return frames
}

export function drawTrail(home: HTMLElement) {
  const paths = [...home.querySelectorAll<SVGPathElement>('[data-home-path]')]
  const viewWidth = document.documentElement.clientWidth
  const viewHeight = window.innerHeight
  const dashes = paths
    .filter((path) => path.dataset.homePath !== 'hero-shadow')
    .flatMap((path) => dashBounds(path))
    .sort((a, b) => a.bottom - b.bottom)
  const visible = dashes.filter(
    (dash) => dash.bottom > 0 && dash.top < viewHeight && dash.right > 0 && dash.left < viewWidth,
  )
  const below = dashes.filter((dash) => dash.top >= viewHeight)
  const start = Math.min(visible[0]?.top ?? viewHeight, viewHeight) - 8
  const edge = visible.at(-1)?.bottom ?? start
  const beat = Math.min(DASH_BEAT_MS, MAX_VISIBLE_DRAW_MS / Math.max(1, visible.length))
  const tracks = paths.map((path) => {
    const { top, height } = (path.ownerSVGElement ?? path).getBoundingClientRect()
    return {
      path,
      maskAt: (line: number) =>
        'center calc(' +
        String(Math.min(line - top - height, 4)) +
        'px - var(--path-feather-offset))',
    }
  })

  const play = (from: number, beats: typeof dashes) => {
    const edges = beats.map((dash) => dash.bottom)
    if (edges.length === 0) {
      return []
    }

    return tracks.map(({ path, maskAt }) =>
      path.animate(trailFrames(from, edges, maskAt), {
        duration: edges.length * beat,
        fill: 'forwards',
      }),
    )
  }

  let cancelled = false
  let animations = play(start, visible)
  const revealAll = () => {
    for (const path of paths) {
      path.style.maskPosition = OPEN_MASK
    }
    for (const animation of animations) {
      animation.cancel()
    }
    animations = []
  }
  const continueBelow = async () => {
    await Promise.allSettled(animations.map((animation) => animation.finished))
    if (cancelled) {
      return
    }
    const visibleAnimations = animations
    animations = play(edge, below)
    if (animations.length === 0) {
      revealAll()
    }
    for (const animation of visibleAnimations) {
      animation.cancel()
    }
    if (animations.length > 0) {
      void finishBelow()
    }
  }
  const finishBelow = async () => {
    await Promise.allSettled(animations.map((animation) => animation.finished))
    if (!cancelled) {
      revealAll()
    }
  }

  return {
    visibleFinished: continueBelow(),
    cancel() {
      cancelled = true
      revealAll()
    },
  }
}
