'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { decodeHomeImage } from '../HomeEntrance'
import { Fire, Moose, Swarm } from './SceneDetails'
import { frameLayout, route, type Layout } from './geometry'
import { trackWalker } from './walker'
import styles from './Trail.module.scss'
import type { Locale } from '@/i18n/routing'

const sceneLabels = { forest: 'shelter', mountain: 'tent', bog: 'bog' } as const

function positionSceneFlights(trail: SVGSVGElement) {
  const viewportWidth = document.documentElement.clientWidth
  for (const scene of Object.keys(sceneLabels)) {
    const layers = trail.querySelectorAll<SVGGElement>(`[data-home-scene-flight="${scene}"]`)
    const bounds = Array.from(layers, (layer) => layer.getBoundingClientRect())
    const offset =
      scene === 'mountain'
        ? -Math.max(...bounds.map((rect) => rect.right)) - 10
        : viewportWidth - Math.min(...bounds.map((rect) => rect.left)) + 10

    for (const layer of layers) {
      layer.style.setProperty('--flight-x', String(offset) + 'px')
    }
  }
}

function sceneImage(name: string) {
  return (
    <image
      data-home-scene-image=""
      href={'/trail/' + name + '.svg'}
      x="-30"
      y="-30"
      width="680"
      height="460"
    />
  )
}

export function Trail({ locale }: { locale: Locale }) {
  const svg = useRef<SVGSVGElement>(null)
  const [layout, setLayout] = useState<Layout>()
  useLayoutEffect(() => {
    const frame = svg.current?.parentElement
    if (!frame) {
      return
    }
    const scenes = frame.querySelectorAll<HTMLElement>('[data-trail-scene]')
    const measure = () => {
      const frameTop = frame.getBoundingClientRect().top
      const layout = Array.from(scenes, (scene) => {
        const section = scene.querySelector('section')?.getBoundingClientRect()

        return {
          textTop: section ? section.top - frameTop : 0,
          textHeight: section?.height ?? 0,
          height: scene.getBoundingClientRect().height,
        }
      })
      setLayout(frameLayout(frame.clientWidth, frame.clientHeight, layout))
    }
    let pending: number | undefined
    const schedule = () => {
      pending ??= requestAnimationFrame(() => {
        pending = undefined
        measure()
      })
    }
    const resize = new ResizeObserver(schedule)
    window.addEventListener('resize', schedule)
    for (const element of scenes) {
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
    const trail = svg.current
    if (!layout || !trail) {
      return
    }

    if (trail.closest('[data-home-positioned="false"]')) {
      positionSceneFlights(trail)
    }

    return trackWalker(trail, route(layout))
  }, [layout])

  const stacked = layout?.stacked
  useEffect(() => {
    const trail = svg.current
    if (stacked === undefined || !trail?.parentElement) {
      return
    }

    const images = [...trail.querySelectorAll<SVGImageElement>('[data-home-scene-image]')]
    let mounted = true
    trail.dataset.homeScenesPending = ''
    const decodeScene = async (image: SVGImageElement) => {
      const source = image.href.baseVal
      if (image.dataset.homeSceneReady === source) {
        return
      }

      await decodeHomeImage(source)
      if (mounted && image.href.baseVal === source) {
        if (trail.closest('[data-home-positioned="true"]')) {
          image.dataset.homeSceneLate = ''
        }
        image.dataset.homeSceneReady = source
      }
    }

    void Promise.allSettled(images.map((image) => decodeScene(image))).finally(() => {
      if (mounted) {
        delete trail.dataset.homeScenesPending
      }
    })

    return () => {
      mounted = false
    }
  }, [locale, stacked])

  return (
    <svg
      ref={svg}
      data-home-position-pending={layout ? undefined : ''}
      data-home-scenes-pending=""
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
  const { k, stacked, left, top } = layout
  const { forest, mountain, bog, start, middle, lower, finish, walk } = route(layout)
  const mode = stacked ? 'narrow' : 'wide'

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
      <path data-walk="" d={walk} fill="none" />
      <g transform={forest.transform} data-home-positioned-art="" data-home-scene-flight="forest">
        {sceneImage('spruce')}
      </g>
      <path className={styles.approach} d={start} data-home-path="body" />
      <use href="#walker" data-layer="forest" data-home-positioned-art="" visibility="hidden" />
      <g
        transform={mountain.transform}
        data-home-positioned-art=""
        data-home-scene-flight="mountain"
      >
        <circle cx="151" cy="110" r="52" fill="#f39200" opacity=".6" />
      </g>
      <path className={styles.path} d={middle} data-home-path="body" />
      <use href="#walker" data-layer="behind" data-home-positioned-art="" visibility="hidden" />
      <g
        transform={mountain.transform}
        data-home-positioned-art=""
        data-home-scene-flight="mountain"
      >
        {sceneImage('fjall')}
      </g>
      <g data-ground="">
        <use href="#walker" data-layer="ground" data-home-positioned-art="" visibility="hidden" />
      </g>
      <path className={styles.path} d={lower} data-home-path="body" />
      <path className={styles.path} d={finish} data-home-path="body" />
      <use href="#walker" data-layer="far" data-home-positioned-art="" visibility="hidden" />
      <g transform={bog.transform} data-home-positioned-art="" data-home-scene-flight="bog">
        {sceneImage('mire')}
      </g>
      <use href="#walker" data-layer="near" data-home-positioned-art="" visibility="hidden" />
      <g transform={forest.transform} data-home-positioned-art="" data-home-scene-flight="forest">
        {sceneImage('spruce-front')}
        <Fire />
      </g>
      <g
        transform={mountain.transform}
        data-home-positioned-art=""
        data-home-scene-flight="mountain"
      >
        {sceneImage('fjall-front')}
        <Swarm />
      </g>
      <g transform={bog.transform} data-home-positioned-art="" data-home-scene-flight="bog">
        {sceneImage('mire-front')}
        <Moose />
      </g>
      {Object.entries(sceneLabels).map(([scene, name], index) => (
        <g
          key={name}
          transform={String.raw`translate(${left[index]} ${top[index]}) scale(${k})`}
          data-home-positioned-art=""
          data-home-scene-flight={scene}
        >
          <image
            key={locale + '-' + mode}
            data-home-scene-image=""
            href={`/trail/${locale}-${mode}-${name}.svg`}
            x={stacked || index === 1 ? 0 : 680}
            y={(stacked ? [0, 780, 1408] : [0, 500, 1000])[index]}
            width={stacked ? 390 : 760}
            height={stacked ? 390 : 570}
          />
        </g>
      ))}
    </>
  )
}
