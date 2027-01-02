'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { decodeHomeImage } from '../HomeEntrance'
import { Fire, Moose, Swarm } from './SceneDetails'
import { frameLayout, route, type Layout } from './geometry'
import { trackWalker } from './walker'
import styles from './Trail.module.scss'
import { scrollAlignmentOffset } from '@/navigation/motion'
import type { Locale } from '@/i18n/routing'

function sceneImage(name: string) {
  return <image href={'/trail/' + name + '.svg'} x="-30" y="-30" width="680" height="460" />
}

export function Trail({ locale }: { locale: Locale }) {
  const svg = useRef<SVGSVGElement>(null)
  const [layout, setLayout] = useState<Layout>()
  useLayoutEffect(() => {
    const frame = svg.current?.parentElement
    if (!frame) {
      return
    }
    const sections = [...frame.querySelectorAll('section')]
    const measure = () => {
      // Keep a completed anchor jump aligned when the stories arrive late.
      // Leave the reader alone once they have scrolled away from the target.
      const target = sections.find(
        (section) =>
          section === document.activeElement && window.location.hash === '#' + section.id,
      )
      const aligned =
        target && Math.abs(target.getBoundingClientRect().top - scrollAlignmentOffset(target)) < 2
      const next = frameLayout(
        frame.clientWidth,
        sections.map((element) => element.offsetHeight),
        sections[2].dataset.picks === '0',
      )
      frame.style.height = String(next.height) + 'px'
      sections.forEach((section, index) => {
        section.style.top = String(next.text[index]) + 'px'
      })
      frame.dataset.ready = ''
      if (aligned) {
        target.scrollIntoView({ block: 'start', behavior: 'instant' })
      }
      setLayout(next)
    }
    // The header observes main. Resize the trail outside the section
    // observer's delivery cycle so the parent can report its new height.
    let pending: number | undefined
    const schedule = () => {
      pending ??= requestAnimationFrame(() => {
        pending = undefined
        measure()
      })
    }
    const resize = new ResizeObserver(schedule)
    window.addEventListener('resize', schedule)
    for (const element of sections) {
      resize.observe(element)
    }
    measure()

    return () => {
      window.removeEventListener('resize', schedule)
      if (pending !== undefined) {
        cancelAnimationFrame(pending)
      }
      resize.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    if (layout && svg.current) {
      return trackWalker(svg.current, route(layout))
    }
  }, [layout])

  const stacked = layout?.stacked
  useEffect(() => {
    const trail = svg.current
    if (stacked === undefined || !trail?.parentElement) {
      return
    }

    const urls = Array.from(trail.querySelectorAll('image'), (image) => image.href.baseVal)
    for (const side of ['::before', '::after']) {
      const background = getComputedStyle(trail.parentElement, side).backgroundImage
      if (background.startsWith('url("')) {
        urls.push(background.slice(5, -2))
      }
    }

    let mounted = true
    trail.setAttribute('data-home-pending', '')
    void Promise.allSettled(urls.map(decodeHomeImage)).then(() => {
      if (mounted) {
        trail.removeAttribute('data-home-pending')
      }
    })

    return () => {
      mounted = false
    }
  }, [locale, stacked])

  return (
    <svg
      ref={svg}
      data-home-pending=""
      className={styles.land}
      aria-hidden="true"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {layout && <Landscape layout={layout} locale={locale} />}
    </svg>
  )
}

function Landscape({ layout, locale }: { layout: Layout; locale: Locale }) {
  const { k, height, width, stacked, left, top } = layout
  const { forest, mountain, bog, start, middle, lower, finish, walk } = route(layout)
  const mode = stacked ? 'narrow' : 'wide'
  const full = document.documentElement.clientWidth
  const side = (width - full) / 2
  const treeSize = k * (stacked ? 0.32 : 1)
  const edge = (name: string, y: number, h: number) => (
    <image
      href={'/trail/' + mode + '-' + name + '.svg'}
      x={side}
      y={y}
      width={full}
      height={h}
      preserveAspectRatio="none"
    />
  )

  return (
    <>
      <defs>
        <clipPath id="ridgeline">
          <path d="M23 235C35 218 31 189 79 175Q115 167 150 155C168 152 186 175 214 169Q259 154 281 155Q305 158 324 169C351 162 380 155 407 140Q435 120 459 137L499 158Q549 174 567 213V0H23Z" />
        </clipPath>
        <g id="walker">
          <circle r="10" fill="#204033" stroke="#fdfbf4" strokeWidth="3" />
          <circle r="4.8" fill="#f39200" />
        </g>
      </defs>
      {edge('top', -1, 110 * k + 1)}
      <path data-walk="" d={walk} fill="none" />
      <g transform={forest.transform}>{sceneImage('spruce')}</g>
      <path className={styles.approach} d={start} />
      <use href="#walker" data-layer="forest" visibility="hidden" />
      <g transform={mountain.transform}>
        <circle cx="151" cy="110" r="52" fill="#f39200" opacity=".6" />
      </g>
      <path className={styles.path} d={middle} />
      <use href="#walker" data-layer="behind" visibility="hidden" />
      <g transform={mountain.transform}>{sceneImage('fjall')}</g>
      <g data-ground="">
        <use href="#walker" data-layer="ground" visibility="hidden" />
      </g>
      <path className={styles.path} d={lower} />
      <path className={styles.path} d={finish} />
      <use href="#walker" data-layer="far" visibility="hidden" />
      <g transform={bog.transform}>{sceneImage('mire')}</g>
      <use href="#walker" data-layer="near" visibility="hidden" />
      <g transform={forest.transform}>
        {sceneImage('spruce-front')}
        <Fire />
      </g>
      <g transform={mountain.transform}>
        {sceneImage('fjall-front')}
        <Swarm />
      </g>
      <g transform={bog.transform}>
        {sceneImage('mire-front')}
        <Moose />
      </g>
      {['shelter', 'tent', 'bog'].map((name, index) => (
        <g key={name} transform={String.raw`translate(${left[index]} ${top[index]}) scale(${k})`}>
          <image
            href={`/trail/${locale}-${mode}-${name}.svg`}
            x={stacked || index === 1 ? 0 : 680}
            y={(stacked ? [0, 780, 1408] : [0, 500, 1000])[index]}
            width={stacked ? 390 : 760}
            height={stacked ? 390 : 570}
          />
        </g>
      ))}
      {edge('hills', height - 190 * k, 190 * k + 1)}
      <image
        href="/trail/west.svg"
        x={side}
        y={height - 190 * treeSize}
        width={180 * treeSize}
        height={190 * treeSize}
      />
      <image
        href="/trail/east.svg"
        x={side + full - 180 * treeSize}
        y={height - 190 * treeSize}
        width={180 * treeSize}
        height={190 * treeSize}
      />
      {edge('foreground', height - 190 * k, 190 * k + 1)}
    </>
  )
}
