import { pointAtY } from '../Hero/heroPath'
import type { Route } from './geometry'
import styles from './Trail.module.scss'
import { sceneMotion } from './sceneMotion'

function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

export function trackWalker(svg: SVGSVGElement, { forest, mountain, bog, scale }: Route) {
  const hero = document.querySelector<HTMLElement>('[data-hero]')
  const trail = hero?.querySelector<SVGPathElement>('[data-route]')
  const path = svg.querySelector<SVGPathElement>('[data-walk]')

  const layers = svg.querySelectorAll<SVGUseElement>('[data-layer]')
  const ground = svg.querySelector('[data-ground]')
  const crest = svg.querySelector('clipPath path')
  const motion = window.matchMedia('(prefers-reduced-motion:no-preference)')
  const insects = svg.querySelector<SVGGElement>('.' + styles.swarm)
  const head = svg.querySelector<SVGGElement>('.' + styles.head)
  const fire = svg.querySelector<SVGGElement>('.' + styles.fire)
  if (!hero || !trail || !path || !ground || !crest || !insects || !head || !fire) {
    return
  }
  const length = path.getTotalLength()
  const motionAt = sceneMotion(fire, insects, head)
  let frame = 0
  function show(index: number, x: number, y: number, size: number) {
    layers[index].setAttribute('transform', String.raw`translate(${x} ${y}) scale(${size})`)
    layers[index].setAttribute('visibility', 'visible')
  }
  const paint = () => {
    frame = 0
    const rect = svg.getBoundingClientRect()
    const moving = motion.matches && !document.hidden
    hero.style.setProperty(
      '--forest-offset',
      String(moving && window.innerWidth > 1000 ? Math.min(window.scrollY * 0.08, 30) : 0) + 'px',
    )
    for (const layer of layers) {
      layer.setAttribute('visibility', 'hidden')
    }
    const remaining = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
    )
    const travelled = window.innerHeight * 0.54 - rect.top
    const available = travelled + remaining
    const advance =
      travelled +
      Math.max(0, rect.height - available) * (Math.max(0, travelled) / Math.max(1, available)) ** 3
    const target = remaining <= 0.5 ? rect.height : Math.min(rect.height, advance)
    const ridge = (target - mountain.y) / scale
    const mire = (target - bog.y) / scale
    motionAt.visit(moving, ridge >= 60 && ridge <= 358, mire >= 147 && mire <= 365)
    if (!moving || rect.bottom <= 0) {
      return
    }
    if (target < 0) {
      if (window.scrollY < 6 || !trail.hasAttribute('d')) {
        return
      }
      const height = hero.offsetHeight
      const from = trail.getPointAtLength(0).y
      const span = height - from
      const distance = window.scrollY * 0.94
      const lag = Math.max(0, target + span - distance) * Math.max(0, 1 - distance / span)
      const y = target + height - lag * smooth(-target / (span * 0.58))
      if (y <= from + 25) {
        return
      }
      const p = pointAtY(trail, trail.getTotalLength(), y)
      show(0, p.x - rect.left, p.y - height, 1)

      return
    }
    if ((ridge >= 84 && ridge < 150) || (mire >= 148 && mire < 156)) {
      return
    }
    let { x, y } = pointAtY(path, length, target)
    let size = 1 + (Math.min(1.16, Math.max(0.63, scale * 1.17)) - 1) * smooth(target / 82)
    // Rise over the mountain crest before switching to the near shore.
    if (ridge >= 150 && ridge < 198) {
      const fraction = (ridge - 150) / 48
      const slope = 2 * fraction - 1
      x = mountain.x + scale * (55 + 25 * (1 - fraction) ** 2)
      y = mountain.y + scale * (176 + 22 * slope ** 2 * (slope < 0 ? 1 : 1.9 - 0.9 * slope))
    }
    if (ridge >= 170 && ridge < 185) {
      const drop = 20 * smooth((ridge - 170) / 15)
      crest.setAttribute(
        'transform',
        String.raw`translate(${mountain.x} ${mountain.y + drop * scale}) scale(${scale})`,
      )
      ground.setAttribute('clip-path', 'url(#ridgeline)')
    } else {
      ground.removeAttribute('clip-path')
    }
    if (mire >= 0 && mire < 156) {
      show(3, x, y, size)
      return
    }
    if (mire >= 156 && mire < 187.5) {
      const fraction = (mire - 156) / 31.5
      const t = fraction + 0.055 * Math.sin(2 * Math.PI * fraction)
      const v = 1 - t
      const bend = (a: number, b: number, c: number, d: number) =>
        v ** 3 * a + 3 * v * v * t * b + 3 * v * t * t * c + t ** 3 * d
      x = bog.x + scale * bend(320.46, 330.2, 355.85, 355)
      y = bog.y + scale * bend(170.69, 178.25, 176.95, 187.5)
      size *= 0.4 + 0.6 * fraction * (2 - fraction)
    }
    const ahead = y + 11.5 * size + 2.85
    let layer = 4
    if (ahead < forest.y + 368.8 * scale) {
      layer = 0
    } else if (ridge < 170) {
      layer = 1
    } else if (ahead < mountain.y + 358 * scale) {
      layer = 2
    }
    show(layer, x, y, size)
  }
  function update() {
    if (!frame) {
      frame = requestAnimationFrame(paint)
    }
  }
  window.addEventListener('scroll', update, { passive: true })
  window.addEventListener('resize', update)
  motion.addEventListener('change', update)
  document.addEventListener('visibilitychange', update)
  paint()

  return () => {
    cancelAnimationFrame(frame)
    motionAt.dispose()
    window.removeEventListener('scroll', update)
    window.removeEventListener('resize', update)
    motion.removeEventListener('change', update)
    document.removeEventListener('visibilitychange', update)
  }
}
