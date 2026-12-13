import type { Map as MapInstance, Marker as PositionMarker, StyleSpecification } from 'maplibre-gl'
import type { useTranslations } from 'next-intl'

import styles from './RouteMap.module.scss'
import { ROUTE_SOURCE, type Point } from './routeFeatures'
import { addLayers, addEndpointLabels, addStopMarker } from './routeLayers'
import { addPositionLayer } from './positionSprite'
import { createTrail } from './trailPosition'
import type { StagePoint } from './stageFeatures'
import { ROUTE_PADDING_PX, MAXIMUM_OVERVIEW_ZOOM } from './useRouteCamera'
import type { PlannedMap } from '@/api/tracking'
import { createPublicMap, loadMapLibre } from '@/maps/publicMap'
import { initialMapLoad } from '@/maps/initialMapLoad'
import {
  addDetailLabelLayer,
  addOutdoorFacilities,
  prepareOutdoorFacilities,
} from '@/maps/detailLabels'

type MapLibrary = Awaited<ReturnType<typeof loadMapLibre>>

export interface ReadySurface {
  route: PlannedMap
  map: MapInstance
  trail: ReturnType<typeof createTrail>
  showFacilities: (visible: boolean) => void
}

interface RouteScene {
  route: PlannedMap
  lines: PlannedMap['lines']
  points: StagePoint[]
  completed: boolean
  aborted: boolean
  areaName?: string
  t: ReturnType<typeof useTranslations<'Site.map'>>
}

interface MapHost {
  inline: HTMLElement
  fullscreen: () => HTMLElement | null
  positionSample: () => HTMLElement | null
  preserveViewport: () => void
  reserveCredits: (map: MapInstance, height: number, revealed: boolean) => void
  onCreate: (map: MapInstance) => void
  onReady: (surface: ReadySurface) => void
  onReveal: (map: MapInstance) => void
  onFailure: () => void
}

/** Start the load deadline on intersection. A late import cannot attach a discarded map. */
export function observeRoute(scene: RouteScene, host: MapHost) {
  let loading: ReturnType<typeof initialMapLoad> | undefined
  let mounted: ReturnType<typeof mountRoute> | undefined
  let disposed = false
  let revealed = false

  async function initialize() {
    const firstLoad = initialMapLoad(() => {
      revealed = true
      if (mounted) {
        host.onReveal(mounted.map)
      }
    }, host.onFailure)
    loading = firstLoad

    try {
      const library = await loadMapLibre()

      if (disposed || firstLoad.signal.aborted) {
        return
      }

      mounted = mountRoute(library, scene, host, firstLoad.unavailable, () => revealed)
      firstLoad.watch(mounted.map, [ROUTE_SOURCE])
    } catch {
      firstLoad.unavailable()
    }
  }

  const observer = new IntersectionObserver(([entry]) => {
    if (!disposed && entry.isIntersecting) {
      observer.disconnect()
      void initialize()
    }
  })
  observer.observe(host.inline)

  return () => {
    disposed = true
    observer.disconnect()
    loading?.dispose()
    mounted?.dispose()
  }
}

function mountRoute(
  library: MapLibrary,
  scene: RouteScene,
  host: MapHost,
  unavailable: () => void,
  revealed: () => boolean,
) {
  const { route, lines, points, completed } = scene
  const { map, showFacilities } = createMap(library, scene, host, unavailable)
  const trail = createTrail(map, route, lines, points, completed)
  const surface = { map, route, trail, showFacilities }
  const layerLifetime = new AbortController()
  let stopMarker: PositionMarker | undefined
  let credits: ReturnType<typeof observeCredits> | undefined
  let removeLayers: (() => void) | undefined

  function dispose() {
    trail.dispose()
    credits?.disconnect()
    layerLifetime.abort()
    removeLayers?.()
    stopMarker?.remove()
    map.remove()
    map.getContainer().remove()
  }

  try {
    host.onCreate(map)
    stopMarker = addStopMarker(map, library.Marker, route)
    credits = observeCredits(map, host, revealed)
    map.on('style.load', () => {
      removeLayers = attachLayers(
        surface,
        scene,
        library.Marker,
        host.positionSample,
        layerLifetime.signal,
      )
      credits?.measure()
      host.onReady(surface)
    })

    return { map, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

function createMap(
  maplibre: MapLibrary,
  scene: RouteScene,
  host: MapHost,
  unavailable: () => void,
) {
  const { t, route } = scene
  const target = host.fullscreen() ?? host.inline
  const bounds = route.bounds as [Point, Point]
  const container = document.createElement('div')
  container.className = styles.mapCanvas
  target.append(container)
  let updateFacilities: ReturnType<typeof prepareOutdoorFacilities> | undefined
  const map = createPublicMap(
    maplibre,
    {
      container,
      cooperativeGestures: target === host.inline,
      bounds,
      fitBoundsOptions: { padding: ROUTE_PADDING_PX, maxZoom: MAXIMUM_OVERVIEW_ZOOM, duration: 0 },
      locale: {
        'Map.Title': t('title'),
        'AttributionControl.ToggleAttribution': t('attribution'),
        'CooperativeGesturesHandler.WindowsHelpText': t('scrollZoom', { key: 'Ctrl' }),
        'CooperativeGesturesHandler.MacHelpText': t('scrollZoom', { key: '⌘' }),
        'CooperativeGesturesHandler.MobileHelpText': t('twoFingerPan'),
      },
    },
    route.style as unknown as StyleSpecification,
    route.tokens,
    t('terrainSources'),
    unavailable,
    (style) => {
      updateFacilities = prepareOutdoorFacilities(style)
    },
  )

  return {
    map,
    showFacilities: (visible: boolean) => {
      updateFacilities?.(map, visible)
    },
  }
}

function observeCredits(map: MapInstance, host: MapHost, revealed: () => boolean) {
  const credits = map.getContainer().querySelector<HTMLElement>('.maplibregl-ctrl-attrib')
  function measure() {
    host.reserveCredits(map, credits?.offsetHeight ?? 0, revealed())
  }

  map.on('movestart', (event) => {
    if (event.originalEvent) {
      host.preserveViewport()
    }
  })

  const observer = credits ? new ResizeObserver(measure) : undefined
  if (credits) {
    observer?.observe(credits)
  }

  return { measure, disconnect: () => observer?.disconnect() }
}

function attachLayers(
  surface: ReadySurface,
  scene: RouteScene,
  Marker: typeof PositionMarker,
  positionSample: MapHost['positionSample'],
  signal: AbortSignal,
) {
  const { map, route, trail } = surface
  const { t, areaName, aborted } = scene
  addLayers(map, route, trail.data(), aborted)
  addPositionLayer(map, ROUTE_SOURCE, route.tokens, positionSample, signal)
  const removeFacilities = addOutdoorFacilities(map, route)
  addDetailLabelLayer(map, route, signal, areaName)
  const removeLabels = addEndpointLabels(map, Marker, route, aborted, (place) =>
    t('plannedFinish', { place }),
  )

  return () => {
    removeFacilities()
    removeLabels()
  }
}
