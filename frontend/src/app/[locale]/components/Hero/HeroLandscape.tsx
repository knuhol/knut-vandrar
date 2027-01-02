'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { heroPath, pointAtY } from './heroPath'
import styles from './Hero.module.scss'
import type { Locale } from '@/i18n/routing'

function cue(width: number, x: number, y: number, trail: SVGPathElement) {
  const length = trail.getTotalLength()
  const at = (target: number) => pointAtY(trail, length, target).x
  let k = Math.min(1.26, width / 1440)
  if (width <= 640) {
    k = Math.max(0.82, Math.min(width / 390, 1.22))
    const left = x - 175 * k,
      top = y - 46 * k

    return {
      dial: [left, top, 50 * k],
      word: [left + 58 * k, top - 3 * k, 103 * k],
      arrow: String.raw`M${x - 94 * k} ${y - 20 * k} q${54 * k} ${-11 * k} ${81 * k} ${11 * k} l-5 -11 m5 11 l-13 1`,
    }
  }
  if (width < 1150) {
    k = Math.max(0.88, Math.min(width / 768, 1.16))
    const center = width * (width <= 1000 ? 0.918 : 0.901)
    const end = y + (width <= 1000 ? 187 : 177) * k

    return {
      dial: [center - 30.5 * k, y + 7 * k, 61 * k],
      word: [center - 36 * k, y + 75 * k, 70 * k],
      arrow: String.raw`M${center + 8 * k} ${y + 129 * k} Q${center + 13 * k} ${end - 9 * k} ${at(end) + 13} ${end} l11 -11 m-11 11 l15 4`,
    }
  }
  const split = width >= 1920
  if (width >= 1565) {
    k = 1
  }
  const size = split ? 82 : 87 * k
  const center = x + (split ? 239 : Math.min((width - x) * 0.74, 213 * k))
  const end = y + (split ? 127 : 171 * k)
  const startY = end - (split ? 98 : 84 * k)
  const left = Math.max(center - size / 2 - 172 * k, at(startY) + 17)
  const textWidth = Math.min(164 * k, center - size / 2 - left - 8)
  const startX = left + textWidth * 0.58
  const tip = at(end) + (split ? 17 : 29 * k)

  return {
    dial: [center - size / 2, end - 128 * k, size],
    word: [left, startY, textWidth],
    arrow: String.raw`M${startX} ${startY + textWidth * 0.22} C${startX - 12 * k} ${end - 5} ${tip + 49 * k} ${end + 19 * k} ${tip} ${end} l21 -6 m-21 6 l11 18`,
  }
}

export function HeroLandscape({ compass, label }: { compass: ReactNode; label: ReactNode }) {
  const locale = useLocale() as Locale
  const t = useTranslations('Site.homepage')
  const route = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const svg = route.current
    if (!svg) {
      return
    }
    const hero = svg.parentElement
    if (!hero) {
      return
    }
    const intro = hero.querySelector<HTMLElement>('[data-intro]')
    const updates = hero.querySelector<HTMLElement>('[data-highlights]')
    const trail = svg.querySelector('path')
    if (!intro || !updates || !trail) {
      return
    }
    const swing = svg.querySelector<SVGGElement>('[data-home-swing]')
    const [dial, word] = svg.querySelectorAll<SVGSVGElement>('[data-cue]')
    const layout = () => {
      const width = hero.clientWidth
      const { x, y, path } = heroPath(hero, intro, updates, locale)
      hero.style.setProperty('--trail-x', String(x) + 'px')
      hero.style.setProperty('--trail-y', String(y) + 'px')
      const period = width >= 2386 ? 19 : 16
      for (const stroke of svg.querySelectorAll<SVGPathElement>('path[data-route]')) {
        stroke.setAttribute('d', path)
        stroke.setAttribute(
          'stroke-dashoffset',
          String(period - (width >= 2386 ? 5.5 : 5) - (trail.getTotalLength() % period)),
        )
      }
      svg.querySelector('g')?.setAttribute('transform', String.raw`translate(${x} ${y})`)
      const { dial: compass, word: label, arrow } = cue(width, x, y, trail)
      const stacked = width > 640 && width < 1150
      word.setAttribute('viewBox', stacked ? '0 0 90 68' : '0 0 166 38')
      word.dataset.cueWord = stacked ? 'stacked' : 'wide'
      for (const [index, image] of [dial, word].entries()) {
        const [left, top, size] = index === 0 ? compass : label
        image.setAttribute('x', String(left))
        image.setAttribute('y', String(top))
        image.setAttribute('width', String(size))
        const ratio = stacked ? 68 / 90 : 38 / 166
        image.setAttribute('height', String(size * (index === 0 ? 128 / 120 : ratio)))
      }
      svg.querySelector('[data-arrow]')?.setAttribute('d', arrow)
      if (swing && svg.closest('[data-home-positioned="false"]')) {
        const bounds = swing.getBoundingClientRect()
        swing.style.setProperty(
          '--flight-x',
          String(document.documentElement.clientWidth - bounds.left + 10) + 'px',
        )
        swing.style.setProperty('--flight-y', String(-bounds.bottom - 10) + 'px')
      }
      delete svg.dataset.homePositionPending
    }
    const observer = new ResizeObserver(layout)
    for (const element of [hero, intro, updates]) {
      observer.observe(element, { box: 'border-box' })
    }
    layout()

    return () => {
      observer.disconnect()
    }
  }, [locale])

  return (
    <svg
      ref={route}
      className={styles.route}
      data-home-position-pending=""
      role="img"
      aria-label={t('scroll')}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        data-route=""
        data-home-path="hero-shadow"
        stroke="#10291e"
        opacity=".34"
        strokeWidth="6"
      />
      <path data-route="" data-home-path="hero" stroke="#ff9e0a" strokeWidth="3.7" />
      <g data-home-positioned-art="">
        <circle r="13" stroke="#fff9e3" strokeWidth="1.5" />
        <circle r="9" stroke="#fff9e3" strokeWidth="3" fill="var(--color-orange)" />
      </g>
      <g data-home-swing="">
        <svg viewBox="0 0 120 128" data-cue="">
          {compass}
        </svg>
        <svg viewBox="0 0 166 38" data-cue="" data-cue-word="wide">
          {label}
        </svg>
        <path data-arrow="" stroke="#fff9e8" strokeWidth="2.6" />
      </g>
    </svg>
  )
}
