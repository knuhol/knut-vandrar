'use client'

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEventHandler,
} from 'react'
import { useTranslations } from 'next-intl'
import type {
  GeoJSONSource,
  Map as MapInstance,
  Marker as PositionMarker,
  StyleSpecification,
} from 'maplibre-gl'

import contour from 'maplibre-contour'
import styles from './RouteMap.module.css'
import { MapCameraControls } from './MapCameraControls'
import { MapFrame } from './MapFrame'
import { MapUnavailable } from './MapUnavailable'
import { positionMotion, stageCursor, type RouteLocation, type StageCursor } from './positionMotion'
import { positionOffset } from './positionOffset'
import { addPositionLayer, setPositionStaleness } from './positionSprite'
import { useOvernightLayer } from './useOvernightLayer'
import { stageFeatures, stagePointsForCursor, type StagePoint } from './stageFeatures'
import { useStageLayer } from './useStageLayer'
import { MediaModal } from '@/components/MediaModal/MediaModal'
import { MediaControl } from '@/components/MediaModal/MediaControl/MediaControl'
import type { OvernightStay, PlannedMap, TrackingProgress } from '@/api/tracking'
import { motionDuration } from '@/navigation/motion'
import { useCharacterShortcutsEnabled } from '@/navigation/shortcutPreferences'
import { usePageShortcut } from '@/navigation/usePageShortcut'

import { addTopography, createTopography, preparePeakLabels } from '@/maps/topography.mjs'
import terrain from '@/maps/topography.json'
import {
  addDetailLabelLayer,
  addOutdoorFacilities,
  prepareOutdoorFacilities,
} from '@/maps/detailLabels'
import { illustrationPaint } from '@/maps/illustrationPaint.mjs'

import 'maplibre-gl/dist/maplibre-gl.css'

type Point = [number, number]
type Lines = number[][][]
const source = 'hike-route'
const routePadding = 32
const endpointLabelClearance = 16
const maximumOverviewZoom = 14

function fitTrail(
  map: MapInstance,
  bounds: [Point, Point],
  creditsHeight: number,
  summary?: DOMRect,
  controls?: DOMRect,
  duration = 0,
) {
  const padding = {
    top: routePadding,
    right: routePadding,
    bottom: creditsHeight + routePadding + endpointLabelClearance,
    left: routePadding,
  }
  if (summary) {
    const viewport = map.getContainer().getBoundingClientRect()
    const [x, y] = positionOffset(viewport, summary, controls)
    // Shift the center of the fit rectangle while preserving edge clearance and
    // reserving enough space to fit the entire route.
    const horizontalRoom = Math.max(0, viewport.width - padding.left - padding.right - routePadding)
    const verticalRoom = Math.max(0, viewport.height - padding.top - padding.bottom - routePadding)
    const horizontal = Math.max(-horizontalRoom, Math.min(horizontalRoom, 2 * x))
    const vertical = Math.max(
      -verticalRoom,
      Math.min(verticalRoom, 2 * y + padding.bottom - padding.top),
    )
    padding.left += Math.max(0, horizontal)
    padding.right += Math.max(0, -horizontal)
    padding.top += Math.max(0, vertical)
    padding.bottom += Math.max(0, -vertical)
  }
  map.fitBounds(bounds, { padding, maxZoom: maximumOverviewZoom, duration, linear: true })
}

function groupAttribution(style: StyleSpecification, terrainLabel: string) {
  const basemap = style.sources.openmaptiles
  if (basemap.type !== 'vector') {
    return
  }
  const groups = [
    basemap.attribution && `<span class="hike-map-credit-group">${basemap.attribution}</span>`,
    `<span class="hike-map-credit-group"><a href="${terrain.provider.attributionUrl}">${terrainLabel}</a></span>`,
  ]
  basemap.attribution = groups.filter(Boolean).join(' ')
}

function displayPoint(point: number[], route: PlannedMap): Point {
  const center = (route.bounds[0][0] + route.bounds[1][0]) / 2
  const delta = point[0] - center
  const lon =
    Math.abs(delta) <= 180 ? point[0] : center + ((((delta + 180) % 360) + 360) % 360) - 180
  return [lon, point[1]]
}

function features(
  route: PlannedMap,
  routeLines: Lines,
  completed: boolean,
  stagePoints: StagePoint[],
  position?: RouteLocation,
) {
  const trailPosition = position ?? route.stop
  const walked: Lines = []
  const remaining: Lines = []
  for (const [index, line] of routeLines.entries()) {
    if (completed || route.tracking_only) {
      walked.push(line)
    } else if (!trailPosition || index > trailPosition.line) {
      remaining.push(line)
    } else if (index < trailPosition.line) {
      walked.push(line)
    } else {
      const point = displayPoint(trailPosition.coordinates, route)
      walked.push([...line.slice(0, trailPosition.edge + 1), point])
      remaining.push([point, ...line.slice(trailPosition.edge + 1)])
    }
  }

  const lines = (kind: string, paths: Lines) => ({
    type: 'Feature' as const,
    properties: { kind },
    geometry: {
      type: 'MultiLineString' as const,
      coordinates: paths,
    },
  })
  const point = (kind: string, coordinates: number[]) => ({
    type: 'Feature' as const,
    properties: { kind },
    geometry: { type: 'Point' as const, coordinates: displayPoint(coordinates, route) },
  })

  const data = {
    type: 'FeatureCollection' as const,
    features: [
      lines('remaining', remaining),
      lines('walked', [...walked, ...(route.connections ?? [])]),
      point(route.circular ? 'loop' : 'start', route.start),
      ...(route.circular ? [] : [point('finish', route.finish)]),
      ...(position ? [point('position', position.coordinates)] : []),
      ...stagePointsForCursor(
        stagePoints,
        trailPosition ? stageCursor(route.lines, trailPosition) : undefined,
      ),
    ],
  }
  return data
}

function finishColor(route: PlannedMap, aborted: boolean) {
  return route.tokens[aborted ? route.overlay.startColorToken : 'orange-dark']
}

function addLayers(
  map: MapInstance,
  route: PlannedMap,
  data: ReturnType<typeof features>,
  aborted: boolean,
) {
  const { tokens, overlay } = route
  map.addSource(source, { type: 'geojson', data })
  const routeColor = tokens[overlay.routeColorToken]
  const outline = tokens[overlay.outlineColorToken]
  const endpoint = tokens[overlay.startColorToken]
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const
  const solidKinds = aborted ? ['walked'] : ['walked', 'remaining']
  map.addLayer({
    id: 'outline',
    source,
    type: 'line',
    layout,
    filter: ['in', ['get', 'kind'], ['literal', solidKinds]],
    paint: { 'line-color': outline, 'line-width': overlay.outlineWidth },
  })
  const remainingLayers: [string, string, number][] = aborted
    ? [
        ['remaining-outline', outline, overlay.outlineWidth],
        ['remaining', endpoint, overlay.routeWidth],
      ]
    : [['remaining', endpoint, overlay.routeWidth]]
  for (const [id, color, width] of remainingLayers) {
    map.addLayer({
      id,
      source,
      type: 'line',
      layout,
      filter: ['==', ['get', 'kind'], 'remaining'],
      paint: {
        'line-color': color,
        'line-width': width,
        // Dash lengths are measured in line widths. Align the stroke and its outline.
        ...(aborted && {
          'line-dasharray': [
            'step',
            ['zoom'],
            ['literal', [2.5, 2.75].map((length) => (length * overlay.routeWidth) / width)],
            10,
            ['literal', [2.5, 4.5].map((length) => (length * overlay.routeWidth) / width)],
          ],
        }),
      },
    })
  }
  map.addLayer({
    id: 'walked',
    source,
    type: 'line',
    layout,
    filter: ['==', ['get', 'kind'], 'walked'],
    paint: { 'line-color': routeColor, 'line-width': overlay.routeWidth },
  })
  map.addLayer({
    id: 'endpoint',
    source,
    type: 'circle',
    filter: ['in', ['get', 'kind'], ['literal', ['start', 'finish', 'loop']]],
    paint: {
      'circle-radius': [
        'case',
        ['==', ['get', 'kind'], 'finish'],
        overlay.markerRadius - 1,
        overlay.markerRadius,
      ],
      'circle-color': [
        'case',
        ['==', ['get', 'kind'], 'finish'],
        finishColor(route, aborted),
        endpoint,
      ],
      'circle-stroke-width': overlay.markerStrokeWidth,
      'circle-stroke-color': outline,
    },
  })
  if (route.circular) {
    map.addLayer({
      id: 'endpoint-loop-ring',
      source,
      type: 'circle',
      filter: ['==', ['get', 'kind'], 'loop'],
      paint: {
        'circle-radius':
          overlay.markerRadius + overlay.markerStrokeWidth + overlay.markerStrokeWidth / 2,
        'circle-color': 'transparent',
        'circle-stroke-width': overlay.markerStrokeWidth,
        'circle-stroke-color': finishColor(route, aborted),
      },
    })
  }
}

function addEndpointLabels(
  map: MapInstance,
  Marker: typeof PositionMarker,
  route: PlannedMap,
  aborted: boolean,
) {
  const endpoints = [
    {
      point: route.start,
      name: route.labels.start || (route.circular ? route.labels.finish : undefined),
      color: route.tokens[route.overlay.startColorToken],
    },
    ...(!route.circular
      ? [{ point: route.finish, name: route.labels.finish, color: finishColor(route, aborted) }]
      : []),
  ]
  const markers = endpoints.flatMap(({ point, name, color }) => {
    if (!name) {
      return []
    }
    const element = document.createElement('div')
    element.className = styles.endpointLabelAnchor
    const label = document.createElement('span')
    label.className = styles.endpointLabel
    label.textContent = name
    label.style.color = color
    element.append(label)
    const coordinates = displayPoint(point, route)
    const marker = new Marker({ element }).setLngLat(coordinates).addTo(map)
    return [{ marker, coordinates, label }]
  })
  function positionLabels() {
    const width = map.getCanvas().clientWidth
    for (const { coordinates, label } of markers) {
      const { x } = map.project(coordinates)
      const placeLeft = x > width / 2
      label.classList.toggle(styles.endpointLabelLeft, placeLeft)
      const available = Math.max(0, Math.min(width, placeLeft ? x : width - x))
      label.style.setProperty('--endpoint-label-space', `${String(available)}px`)
    }
  }
  map.on('move', positionLabels)
  map.on('resize', positionLabels)
  positionLabels()
  return () => {
    map.off('move', positionLabels)
    map.off('resize', positionLabels)
    for (const { marker } of markers) {
      marker.remove()
    }
  }
}

export function RouteMap({
  draft = false,
  route,
  progress,
  replayControl,
  trackingStages = false,
  overnightStays,
  timeZone,
  startsAt,
  effectiveTime,
  stalePosition = false,
  completed = false,
  aborted = false,
  areaName,
  hikeId,
  hasMapShareCard,
  overlay,
  overlayExpanded = true,
}: {
  route: PlannedMap
  progress?: TrackingProgress
  trackingStages?: boolean
  replayControl?: { active: boolean; onToggle: () => void }
  overnightStays: OvernightStay[]
  timeZone: string
  startsAt?: string
  effectiveTime?: number
  stalePosition?: boolean
  completed?: boolean
  aborted?: boolean
  areaName?: string
  draft?: boolean
  hikeId: string
  hasMapShareCard?: boolean
  overlay?: React.ReactNode
  overlayExpanded?: boolean
}) {
  const t = useTranslations('Site.map')
  const host = useRef<HTMLDivElement>(null)
  const fullscreenHost = useRef<HTMLDivElement>(null)
  const mapFrame = useRef<HTMLDivElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const toggleControlsRef = useRef<HTMLDivElement>(null)
  const keepViewport = useRef(false)
  const creditsHeight = useRef(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [following, setFollowing] = useState(false)
  const [mapState, setMapState] = useState<{ map: MapInstance; route: PlannedMap }>()
  const readyMap = mapState?.route === route ? mapState.map : undefined
  const [overnightsEnabled, setOvernightsEnabled] = useState(true)
  const [stageMode, setStageMode] = useState(true)
  const [outdoorFacilitiesVisible, setOutdoorFacilitiesVisible] = useState(false)
  const stagesAvailable = Boolean(route.stages?.length)
  const visibleStays = useMemo(
    () => overnightStays.filter((stay) => stay.location_status === 'land'),
    [overnightStays],
  )
  useOvernightLayer({
    map: readyMap,
    stays: visibleStays,
    tokens: route.tokens,
    trailColor: route.tokens[route.overlay.routeColorToken],
    enabled: overnightsEnabled,
    timeZone,
    startsAt,
    effectiveTime,
  })
  const updateOutdoorFacilities = useRef<((visible: boolean) => void) | undefined>(undefined)
  const mapRef = useRef<MapInstance | null>(null)
  const routeLines = useMemo(
    () => route.lines.map((line) => line.map((point) => displayPoint(point, route))),
    [route],
  )
  const stageData = useMemo(() => stageFeatures(route, routeLines), [route, routeLines])
  const [renderedCursor, setRenderedCursor] = useState<StageCursor>()
  const paintedCursor = useRef<StageCursor | undefined>(undefined)
  useStageLayer({
    map: readyMap,
    route,
    stageData,
    pointSource: source,
    enabled: stagesAvailable && stageMode,
    statuses: progress?.stage_statuses,
    timeZone,
    tracking: trackingStages,
    completed,
    cursor: renderedCursor,
    restoreFocus: () => {
      toggleControlsRef.current
        ?.querySelector<HTMLButtonElement>('[data-stage-toggle] button')
        ?.focus({
          preventScroll: true,
        })
    },
  })
  useEffect(() => {
    if (readyMap && readyMap === mapRef.current) {
      updateOutdoorFacilities.current?.(outdoorFacilitiesVisible)
    }
  }, [outdoorFacilitiesVisible, readyMap])

  const latest = useRef<ReturnType<typeof features> | undefined>(undefined)
  const latestStaleness = useRef(stalePosition)
  const markerLocation = useRef<RouteLocation | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const longitude = progress?.position?.coordinates[0]
  const latitude = progress?.position?.coordinates[1]
  const positionLine = progress?.position?.line
  const positionEdge = progress?.position?.edge
  const progressFinished = !route.tracking_only && progress?.remaining === 0
  const characterShortcutsEnabled = useCharacterShortcutsEnabled()

  function openFullscreen() {
    keepViewport.current = true
    setFullscreen(true)
  }

  usePageShortcut(
    'm',
    () => {
      if (!mapRef.current) {
        return false
      }
      openFullscreen()
    },
    { enabled: !fullscreen && !failed },
  )

  useEffect(() => {
    if (!readyMap || readyMap !== mapRef.current) {
      return
    }
    let pending: { cursor?: StageCursor } | undefined
    function publishCursor() {
      if (!pending || !readyMap?.isSourceLoaded(source)) {
        return
      }
      const { cursor } = pending
      pending = undefined
      const previous = paintedCursor.current
      if (
        previous?.line !== cursor?.line ||
        previous?.atEnd !== cursor?.atEnd ||
        previous?.atStart !== cursor?.atStart
      ) {
        paintedCursor.current = cursor
        setRenderedCursor(cursor)
      }
    }
    readyMap.on('render', publishCursor)
    const unsubscribe = () => {
      readyMap.off('render', publishCursor)
    }
    const updateTrail = (location: RouteLocation | undefined, finished: boolean) => {
      pending = { cursor: location && stageCursor(route.lines, location) }
      const data = features(route, routeLines, completed || finished, stageData.points, location)
      latest.current = data
      return readyMap.getSource<GeoJSONSource>(source)?.setData(data)
    }
    if (
      longitude === undefined ||
      latitude === undefined ||
      positionLine === undefined ||
      positionEdge === undefined
    ) {
      markerLocation.current = undefined
      void updateTrail(undefined, progressFinished)
      return unsubscribe
    }

    const target = { line: positionLine, edge: positionEdge, coordinates: [longitude, latitude] }
    const previous = markerLocation.current
    const duration = motionDuration(readyMap.getContainer(), '--duration-map-position')
    const sample = previous && duration ? positionMotion(route.lines, previous, target) : undefined

    if (!sample) {
      markerLocation.current = target
      void updateTrail(target, progressFinished)
      return unsubscribe
    }

    const startedAt = performance.now()
    let frame: number
    let cancelled = false
    const move = (now: number) => {
      if (mapRef.current !== readyMap) {
        return
      }
      const progress = Math.min((now - startedAt) / duration, 1)
      const eased = 1 - (1 - progress) ** 3
      const location = sample(eased)
      markerLocation.current = location
      const rendered = updateTrail(location, progress === 1 && progressFinished)
      if (progress < 1) {
        const schedule = () => {
          if (!cancelled) {
            frame = requestAnimationFrame(move)
          }
        }
        // Keep at most one trail update in flight so geometry work cannot queue up.
        if (rendered) {
          void rendered.then(schedule, schedule)
        } else {
          schedule()
        }
      }
    }
    frame = requestAnimationFrame(move)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      unsubscribe()
    }
  }, [
    completed,
    latitude,
    longitude,
    positionEdge,
    positionLine,
    progressFinished,
    readyMap,
    route,
    routeLines,
    stageData,
  ])

  useEffect(() => {
    latestStaleness.current = stalePosition
    if (readyMap && readyMap === mapRef.current) {
      setPositionStaleness(readyMap, stalePosition)
    }
  }, [readyMap, stalePosition])

  useLayoutEffect(() => {
    const map = mapRef.current
    const target = fullscreen ? fullscreenHost.current : host.current
    if (map && target) {
      target.append(map.getContainer())
      if (fullscreen) {
        map.cooperativeGestures.disable()
      } else if (!map.cooperativeGestures.isEnabled()) {
        map.cooperativeGestures.enable()
      }
      const frame = requestAnimationFrame(() => {
        map.resize()
      })
      return () => {
        cancelAnimationFrame(frame)
      }
    }
  }, [fullscreen])

  useEffect(() => {
    if (!following || !readyMap || longitude === undefined || latitude === undefined || failed) {
      return
    }
    const map = readyMap
    const coordinates = displayPoint([longitude, latitude], route)
    const summary = overlayExpanded ? summaryRef.current : null
    const controls = toggleControlsRef.current
    let previousTarget: { width: number; height: number; offset: Point } | undefined
    function center(animate = true) {
      if (mapRef.current !== map) {
        return
      }
      const viewport = map.getContainer().getBoundingClientRect()
      const { width, height } = viewport
      if (!width || !height) {
        return
      }
      const offset = positionOffset(
        viewport,
        summary?.getBoundingClientRect(),
        controls?.getBoundingClientRect(),
      )
      if (
        previousTarget?.width === width &&
        previousTarget.height === height &&
        previousTarget.offset[0] === offset[0] &&
        previousTarget.offset[1] === offset[1]
      ) {
        return
      }
      previousTarget = { width, height, offset }
      map.panTo(coordinates, {
        offset,
        animate,
        duration: motionDuration(map.getContainer(), '--duration-map-position'),
      })
    }

    const realign = () => {
      center(false)
    }
    const observer = new ResizeObserver(realign)
    if (summary) {
      observer.observe(summary)
    }
    if (controls) {
      observer.observe(controls)
    }
    const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')
    if (credits) {
      observer.observe(credits)
    }
    map.on('resize', realign)
    center()
    return () => {
      observer.disconnect()
      map.off('resize', realign)
    }
  }, [failed, readyMap, following, fullscreen, latitude, longitude, overlayExpanded, route])

  useEffect(() => {
    const inlineHost = host.current
    if (!inlineHost || failed) {
      return
    }
    let disposed = false
    let map: MapInstance | undefined
    let stopMarker: PositionMarker | undefined
    let removeOutdoorFacilities: (() => void) | undefined
    let removeEndpointLabels: (() => void) | undefined
    const labelRequests = new AbortController()
    let creditsObserver: ResizeObserver | undefined
    let topography: ReturnType<typeof createTopography> = null

    async function initialize() {
      try {
        const maplibre = await import(/* webpackChunkName: 'hike-map' */ 'maplibre-gl')
        const target = fullscreenHost.current ?? inlineHost
        if (disposed || !target) {
          return
        }
        const { Map, Marker, setWorkerUrl } = maplibre
        // Let Next serve the worker from the same pinned package as the map bundle.
        setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href)
        const bounds = route.bounds as [Point, Point]
        const style = illustrationPaint(route.style as unknown as StyleSpecification, route.tokens)
        preparePeakLabels(style, terrain)
        const updateFacilities = prepareOutdoorFacilities(style)
        groupAttribution(style, t('terrainSources'))
        const container = document.createElement('div')
        container.className = `${styles.mapCanvas} h-full w-full`
        target.append(container)
        topography = createTopography(maplibre, contour, terrain, 90_000)
        map = new Map({
          container,
          style,
          attributionControl: { compact: false },
          cooperativeGestures: target === inlineHost,
          bounds,
          fitBoundsOptions: { padding: routePadding, maxZoom: maximumOverviewZoom, duration: 0 },
          locale: {
            'Map.Title': t('title'),
            'AttributionControl.ToggleAttribution': t('attribution'),
            'CooperativeGesturesHandler.WindowsHelpText': t('scrollZoom', { key: 'Ctrl' }),
            'CooperativeGesturesHandler.MacHelpText': t('scrollZoom', { key: '⌘' }),
            'CooperativeGesturesHandler.MobileHelpText': t('twoFingerPan'),
          },
        })
        const basemap = style.sources.openmaptiles
        map.on('error', ({ error }) => {
          if (basemap.type === 'vector' && 'url' in error && error.url === basemap.url) {
            setFailed(true)
          }
        })
        mapRef.current = map
        if (route.stop) {
          const stopElement = document.createElement('div')
          stopElement.className = styles.stop
          stopElement.style.color = route.tokens[route.overlay.startColorToken]
          stopElement.style.setProperty(
            '--stop-outline-color',
            route.tokens[route.overlay.outlineColorToken],
          )
          stopElement.style.setProperty(
            '--stop-outline-width',
            `${String(route.overlay.markerStrokeWidth)}px`,
          )
          stopElement.append(document.createElement('span'))
          stopElement.setAttribute('aria-hidden', 'true')
          stopMarker = new Marker({ element: stopElement })
            .setLngLat(displayPoint(route.stop.coordinates, route))
            .addTo(map)
        }
        const initializedMap = map
        const credits = container.querySelector<HTMLElement>('.maplibregl-ctrl-attrib')
        function reserveCreditsSpace() {
          const height = credits?.offsetHeight ?? 0
          creditsHeight.current = height
          mapFrame.current?.style.setProperty('--map-credits-height', `${String(height)}px`)
          if (!keepViewport.current) {
            fitTrail(initializedMap, bounds, height)
          }
        }
        initializedMap.on('movestart', (event) => {
          if (event.originalEvent) {
            keepViewport.current = true
          }
        })
        if (credits) {
          creditsObserver = new ResizeObserver(reserveCreditsSpace)
          creditsObserver.observe(credits)
        }
        initializedMap.on('style.load', () => {
          addTopography(initializedMap, topography, terrain, route.tokens)
          addLayers(
            initializedMap,
            route,
            latest.current ?? features(route, routeLines, completed, stageData.points),
            aborted,
          )
          addPositionLayer(initializedMap, source, route.tokens, latestStaleness.current)
          removeOutdoorFacilities = addOutdoorFacilities(initializedMap, route)
          updateOutdoorFacilities.current = (visible) => {
            updateFacilities(initializedMap, visible)
          }
          addDetailLabelLayer(initializedMap, route, labelRequests.signal, areaName)
          removeEndpointLabels = addEndpointLabels(initializedMap, Marker, route, aborted)
          reserveCreditsSpace()
          setMapState({ map: initializedMap, route })
        })
      } catch {
        if (!disposed) {
          setFailed(true)
        }
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        void initialize()
      }
    })
    observer.observe(inlineHost)
    return () => {
      disposed = true
      observer.disconnect()
      creditsObserver?.disconnect()
      labelRequests.abort()
      updateOutdoorFacilities.current = undefined
      removeOutdoorFacilities?.()
      removeEndpointLabels?.()
      stopMarker?.remove()
      markerLocation.current = undefined
      paintedCursor.current = undefined
      setRenderedCursor(undefined)
      latest.current = undefined
      map?.remove()
      map?.getContainer().remove()
      topography?.dispose()
      mapRef.current = null
      setMapState(undefined)
    }
  }, [aborted, areaName, completed, failed, route, routeLines, stageData, t])

  useLayoutEffect(() => {
    const toggles = toggleControlsRef.current
    const controls = toggles?.parentElement
    if (!toggles || !controls) {
      return
    }
    function reserveToggleSpace() {
      controls?.style.setProperty('--map-toggle-height', `${String(toggles?.offsetHeight ?? 0)}px`)
    }
    reserveToggleSpace()
    const observer = new ResizeObserver(reserveToggleSpace)
    observer.observe(toggles)
    return () => {
      observer.disconnect()
    }
  }, [failed, fullscreen])

  if (failed) {
    return <MapUnavailable draft={draft} hikeId={hikeId} hasMapShareCard={hasMapShareCard} />
  }

  const summary = overlay && (
    <div ref={summaryRef} className={`pointer-events-none absolute z-10 w-fit ${styles.summary}`}>
      {overlay}
    </div>
  )

  const centerControl = progress?.position && (
    <MediaControl
      presentation="map"
      action="center"
      label={t('followPosition')}
      caption={t('toggleLabels.position')}
      disabled={!readyMap}
      pressed={following}
      onClick={() => {
        keepViewport.current = true
        if (following) {
          mapRef.current?.stop()
        }
        setFollowing(!following)
      }}
    />
  )
  function showWholeTrail() {
    const map = mapRef.current
    if (map) {
      setFollowing(false)
      keepViewport.current = true
      fitTrail(
        map,
        route.bounds as [Point, Point],
        creditsHeight.current,
        overlayExpanded ? summaryRef.current?.getBoundingClientRect() : undefined,
        toggleControlsRef.current?.getBoundingClientRect(),
        motionDuration(map.getContainer(), '--duration-map-position'),
      )
    }
  }

  function mapControls(close?: MouseEventHandler<HTMLButtonElement>) {
    const expanded = close !== undefined
    const active = fullscreen === expanded

    return (
      <div
        className={`${styles.controlFrame} pointer-events-none absolute inset-0 z-10 ${expanded ? styles.fullscreenControls : ''}`}
      >
        <div className={`${styles.actions} pointer-events-auto z-20 flex flex-col gap-2`}>
          {close ? (
            <MediaControl presentation="map" action="close" label={t('close')} onClick={close} />
          ) : (
            <MediaControl
              presentation="map"
              action="expand"
              label={t('open')}
              onClick={openFullscreen}
            />
          )}
          {active && (
            <>
              <MapCameraControls map={readyMap} />
              <MediaControl
                presentation="map"
                action="overview"
                label={t('showWholeTrail')}
                onClick={showWholeTrail}
              />
            </>
          )}
        </div>
        {active && (
          <>
            {summary}
            <div
              ref={toggleControlsRef}
              className={`${styles.toggles} z-20 flex flex-wrap items-end gap-x-5 gap-y-2`}
            >
              {replayControl && (
                <div className="pointer-events-auto">
                  <MediaControl
                    presentation="map"
                    action={replayControl.active ? 'stop' : 'play'}
                    label={t('startReplay')}
                    caption={t('toggleLabels.replay')}
                    tone="alert"
                    pressed={replayControl.active}
                    onClick={replayControl.onToggle}
                  />
                </div>
              )}
              <div className="pointer-events-auto ms-auto flex flex-wrap justify-end gap-2">
                <MediaControl
                  presentation="map"
                  action="outdoorFacilities"
                  label={t('outdoorFacilities')}
                  caption={t('toggleLabels.places')}
                  pressed={outdoorFacilitiesVisible}
                  disabled={!readyMap}
                  onClick={() => {
                    setOutdoorFacilitiesVisible((visible) => !visible)
                  }}
                />
                {stagesAvailable && (
                  <span data-stage-toggle="">
                    <MediaControl
                      presentation="map"
                      action="stages"
                      label={t('stageMode')}
                      caption={t('toggleLabels.stages')}
                      pressed={stageMode}
                      disabled={!readyMap}
                      onClick={() => {
                        setStageMode(!stageMode)
                      }}
                    />
                  </span>
                )}
                {visibleStays.length > 0 && (
                  <MediaControl
                    presentation="map"
                    action="overnights"
                    label={t('overnights')}
                    caption={t('toggleLabels.nights')}
                    pressed={overnightsEnabled}
                    disabled={!readyMap}
                    onClick={() => {
                      setOvernightsEnabled(!overnightsEnabled)
                    }}
                  />
                )}
                {centerControl}
              </div>
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <MapFrame ref={mapFrame}>
      <div ref={host} className="absolute inset-0 overflow-hidden bg-cream" />
      {mapControls()}
      {fullscreen && (
        <MediaModal
          title={t('title')}
          closeLabel={t('close')}
          keyboardShortcuts={characterShortcutsEnabled ? '0' : undefined}
          onKeyDown={(event) => {
            if (
              characterShortcutsEnabled &&
              event.key === '0' &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              event.preventDefault()
              showWholeTrail()
            }
          }}
          onClose={() => {
            setFullscreen(false)
          }}
        >
          {(close) => (
            <>
              {mapControls(close)}
              <div ref={fullscreenHost} className="h-full w-full" />
            </>
          )}
        </MediaModal>
      )}
    </MapFrame>
  )
}
