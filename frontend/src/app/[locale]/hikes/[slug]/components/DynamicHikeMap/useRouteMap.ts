import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import type { Map as MapInstance } from 'maplibre-gl'

import { setPositionStaleness } from './positionSprite'
import { displayPoint, ROUTE_SOURCE } from './routeFeatures'
import { observeRoute, type ReadySurface } from './routeSurface'
import { stageFeatures } from './stageFeatures'
import { useTrailPosition } from './trailPosition'
import { useOvernightLayer } from './useOvernightLayer'
import { useRouteCamera } from './useRouteCamera'
import { useStageLayer } from './useStageLayer'
import type { OvernightStay, PlannedMap, TrackingProgress } from '@/api/tracking'

export interface RouteOptions {
  route: PlannedMap
  progress?: TrackingProgress
  trackingStages?: boolean
  overnightStays: OvernightStay[]
  timeZone: string
  startsAt?: string
  effectiveTime?: number
  stalePosition?: boolean
  completed?: boolean
  aborted?: boolean
  areaName?: string
  overlayExpanded?: boolean
}

/** A style can accept layers before the map has a visible frame. Reveal only the same map. */
export function useRouteMap(options: RouteOptions) {
  const {
    route,
    progress,
    completed = false,
    aborted = false,
    stalePosition = false,
    areaName,
    overlayExpanded = true,
  } = options
  const t = useTranslations('Site.map')
  const mapRef = useRef<MapInstance | null>(null)
  const positionSample = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const [surface, setSurface] = useState<ReadySurface>()
  const [loadedMap, setLoadedMap] = useState<MapInstance>()
  const active = surface?.route === route ? surface : undefined
  const readyMap = active?.map
  const revealed = Boolean(readyMap && readyMap === loadedMap)

  const routeLines = useMemo(
    () => route.lines.map((line) => line.map((point) => displayPoint(point, route))),
    [route],
  )
  const stageData = useMemo(() => stageFeatures(route, routeLines), [route, routeLines])

  const camera = useRouteCamera({
    mapRef,
    readyMap,
    route,
    progress,
    overlayExpanded,
    failed,
    revealed,
  })
  const { host, fullscreenHost, preserveViewport, reserveCredits, toggleControlsRef } = camera
  const layers = useRouteLayers(options, active, stageData, toggleControlsRef)

  useEffect(() => {
    if (readyMap) {
      setPositionStaleness(readyMap, stalePosition)
    }
  }, [readyMap, stalePosition])

  useEffect(() => {
    const inline = host.current
    if (!inline || failed) {
      return
    }

    const scene = {
      route,
      lines: routeLines,
      points: stageData.points,
      completed,
      aborted,
      areaName,
      t,
    }
    const dispose = observeRoute(scene, {
      inline,
      fullscreen: () => fullscreenHost.current,
      positionSample: () => positionSample.current?.firstElementChild as HTMLElement | null,
      preserveViewport,
      reserveCredits,
      onCreate: (map) => {
        mapRef.current = map
      },
      onReady: setSurface,
      onReveal: setLoadedMap,
      onFailure: () => {
        setFailed(true)
      },
    })

    return () => {
      dispose()
      mapRef.current = null
      setSurface(undefined)
    }
  }, [
    aborted,
    areaName,
    completed,
    failed,
    route,
    routeLines,
    stageData,
    t,
    host,
    fullscreenHost,
    preserveViewport,
    reserveCredits,
  ])

  return { readyMap, revealed, failed, positionSample, camera, layers }
}

function useRouteLayers(
  options: RouteOptions,
  surface: ReadySurface | undefined,
  stageData: ReturnType<typeof stageFeatures>,
  toggleControlsRef: RefObject<HTMLDivElement | null>,
) {
  const {
    overnightStays,
    route,
    progress,
    trackingStages = false,
    completed = false,
    timeZone,
    startsAt,
    effectiveTime,
  } = options
  const readyMap = surface?.map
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

  const renderedCursor = useTrailPosition(surface?.trail, progress)

  useStageLayer({
    map: readyMap,
    route,
    stageData,
    pointSource: ROUTE_SOURCE,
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
    surface?.showFacilities(outdoorFacilitiesVisible)
  }, [outdoorFacilitiesVisible, surface])

  return {
    outdoorFacilitiesVisible,
    stagesAvailable,
    stageMode,
    overnightsEnabled,
    hasStays: visibleStays.length > 0,
    toggleFacilities: () => {
      setOutdoorFacilitiesVisible((visible) => !visible)
    },
    toggleStages: () => {
      setStageMode(!stageMode)
    },
    toggleOvernights: () => {
      setOvernightsEnabled(!overnightsEnabled)
    },
  }
}
