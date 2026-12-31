import type { Locale } from '@/i18n/routing'

export function trailScale(width: number) {
  return width <= 1000 ? Math.min(1.33, width / 390) : Math.min(1, width / 1440)
}

// Match the forest exit to the approach painted on the body SVG.
export function trailExit(width: number) {
  const scale = trailScale(width)
  if (width > 1000) {
    return width / 2 + 32 * scale
  }

  return width / 2 - 5 * scale + Math.max(0, Math.min(width, 760) - 390 * scale) * 0.18
}

export function heroPath(
  hero: HTMLElement,
  intro: HTMLElement,
  updates: HTMLElement,
  locale: Locale,
) {
  const width = hero.clientWidth
  const height = hero.offsetHeight
  const top = intro.offsetTop
  const news = updates.offsetTop
  const edge = trailExit(width)
  const ongoing = hero.dataset.ongoing === 'true'
  const phone = width <= 640
  const tablet = width <= 1000
  const header = hero.offsetTop
  let x = width / 2 + Math.min(640, width * 0.278)
  let y = top - (tablet ? 54 : 49)
  let curve: string
  if (width >= 1920) {
    x = width / 2 + 346
    y = (height + header) * 0.365 - header
    const p = (u: number, v: number) => [edge + (x - edge) * u, y + (height - y) * v].join(' ')
    const swedish = locale === 'sv' && !ongoing
    curve = String.raw`C${p(0.98, 0.145)} ${p(swedish ? 0.59 : 0.48, 0.16)} ${p(swedish ? 0.61 : 0.56, 0.36)} S${p(0.78, 0.59)} ${p(0.48, 0.707)} C${p(0.22, 0.8084)} ${p(0, 0.82)} ${edge} ${height}`
  } else if (width >= 1565) {
    x = width * 0.79
    y = Math.min(top + intro.offsetHeight / 2 - 170, (height + header) * 0.39 - header)
    const span = news - y
    const shift = locale === 'en' && !ongoing ? 0 : Math.min(1, Math.max(0, (1900 - width) / 215))
    const control = (u: number, v: number, dx: number) =>
      [edge + (x - edge) * u + shift * dx, y + span * v].join(' ')
    const turn = edge + (x - edge) * 0.49 + shift * 90
    const bend = y + span * 0.58 + shift * 12
    const bottom = Math.max(news - 19, top + intro.offsetHeight + 52)
    curve = String.raw`C${control(1.005, 0.148, 19)} ${control(0.883, 0.25, 19)} ${control(0.737, 0.329, 45)} `
    if (locale !== 'en' && !ongoing) {
      curve += String.raw`S${turn + 52} ${bend - 57} ${turn} ${bend} C${turn - 52} ${bend + 57} ${edge - 14} ${bottom - 3} ${edge - 14} ${bottom + 18} C${edge - 14} ${bottom + 52} ${edge} ${height - 41} ${edge} ${height}`
    } else {
      curve += String.raw`S${control(0.66, 0.508, 45)} ${control(0.49, 0.58, 86)} C${control(0.38, 0.655, 86)} ${control(0.13, 0.75, 35)} ${control(0.014, 0.884, 0)} C${control(-0.0022, 0.9668, 0)} ${edge - 14} ${height - 118} ${edge - 14} ${height - 91} C${edge - 14} ${height - 58} ${edge} ${height - 41} ${edge} ${height}`
    }
  } else if (phone) {
    x = width - Math.min(width * 0.14, 71)
    y = top - Math.min(52, (42 * width) / 390)
    const tight =
      locale === 'cs' && ongoing ? width < 456 : width < 421 && !ongoing && locale !== 'en'
    const right = width - (width < 355 ? 18 : 24) + (tight ? 7 : 0)
    curve = String.raw`C${x + 3} ${y + 20} ${right + 4} ${top - 17} ${right - 1} ${top + 14} S${right - (tight ? 6 : 19)} ${top + 90} ${right - 5} ${top + 143} S${right + 2} ${news - 60} ${right - 4} ${news - 13} C${right - 8} ${news + 40} ${right + 12} ${news + 49} ${right - 1} ${height - 96} C${right - 15} ${height - 23} ${edge} ${height - 39} ${edge} ${height}`
  } else {
    const slim = !tablet && width < 1150
    let turn = tablet ? width * 0.85 : width * 0.66 + (slim ? 32 : 0)
    const span = slim ? 95 : Math.min(190, 70 + Math.max(0, width - 1260) * 0.39)
    const ratio = tablet ? 0.71 : 0.56
    let middle = Math.max(top + (news - top) * (slim ? 0.675 : ratio), news - (tablet ? 74 : span))
    if (!tablet && locale !== 'en' && !ongoing) {
      const bounds = intro.lastElementChild?.lastElementChild?.getBoundingClientRect()
      if (bounds) {
        turn = Math.max(turn, bounds.right + 21)
      }
      middle = Math.max(middle, Math.min(news - 38, top + intro.offsetHeight + 12))
    }
    const bend = width / 2 + (tablet ? -6 : 20) * trailScale(width)
    curve = String.raw`C${x + 8} ${y + 62} ${turn + (tablet ? 60 : 102)} ${middle - 32} ${turn} ${middle} S${bend} ${news - Math.min(55, (news - middle) * 0.55)} ${bend} ${news + 12} C${bend} ${news + 57} ${edge} ${height - 37} ${edge} ${height}`
  }

  return { x, y, path: String.raw`M${x} ${y} ${curve}` }
}

export function pointAtY(path: SVGPathElement, length: number, y: number) {
  let low = 0,
    high = length
  for (let index = 0; index < 16; index++) {
    const mid = (low + high) / 2
    if (path.getPointAtLength(mid).y < y) {
      low = mid
    } else {
      high = mid
    }
  }

  return path.getPointAtLength((low + high) / 2)
}
