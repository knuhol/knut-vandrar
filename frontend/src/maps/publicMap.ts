import type * as MapLibre from 'maplibre-gl'
import contour from 'maplibre-contour'

import styles from './PublicMap.module.scss'
import credits from './attribution.json'
import { illustrationPaint } from './illustrationPaint.mjs'
import terrain from './topography.json'
import { addTopography, createTopography, preparePeakLabels } from './topography.mjs'

type Topography = NonNullable<ReturnType<typeof createTopography>>
let topography: Topography | null = null
let mapCount = 0

export async function loadMapLibre() {
  const maplibre = await import(/* webpackChunkName: 'hike-map' */ 'maplibre-gl')
  maplibre.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href)

  return maplibre
}

export function mapAttribution(terrainLabel: string, basemap = credits.basemap) {
  return [
    basemap && `<span class="hike-map-credit-group">${basemap}</span>`,
    `<span class="hike-map-credit-group"><a href="${terrain.provider.attributionUrl}">${terrainLabel}</a></span>`,
  ]
    .filter(Boolean)
    .join(' ')
}

export function createPublicMap(
  maplibre: typeof MapLibre,
  options: Omit<MapLibre.MapOptions, 'style'>,
  source: MapLibre.StyleSpecification,
  tokens: Record<string, string>,
  terrainLabel: string,
  onUnavailable: () => void,
  prepareStyle?: (style: MapLibre.StyleSpecification) => void,
) {
  if (typeof options.container !== 'string') {
    options.container.classList.add(styles.canvas)
  }
  const style = illustrationPaint(source, tokens)
  preparePeakLabels(style, terrain)
  prepareStyle?.(style)
  const basemap = style.sources.openmaptiles
  if (basemap.type === 'vector') {
    basemap.attribution = mapAttribution(terrainLabel, basemap.attribution)
  }

  topography ??= createTopography(maplibre, contour, terrain, 90_000)
  try {
    const map = new maplibre.Map({ attributionControl: { compact: false }, ...options, style })
    mapCount += 1
    map.on('error', ({ error }) => {
      if (basemap.type === 'vector' && 'url' in error && error.url === basemap.url) {
        onUnavailable()
      }
    })
    map.on('style.load', () => {
      addTopography(map, topography, terrain, tokens)
    })
    map.once('remove', () => {
      mapCount -= 1
      releaseTopography()
    })

    return map
  } catch (error) {
    releaseTopography()
    throw error
  }
}

function releaseTopography() {
  if (mapCount === 0) {
    topography?.dispose()
    topography = null
  }
}

export function moveMapSurface(map: MapLibre.Map, target: HTMLElement, fullscreen: boolean) {
  if (map.getContainer().parentElement === target) {
    return
  }
  target.append(map.getContainer())
  if (fullscreen) {
    map.cooperativeGestures.disable()
  } else {
    map.cooperativeGestures.enable()
  }
  const frame = requestAnimationFrame(() => map.resize())

  return () => {
    cancelAnimationFrame(frame)
  }
}
