import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Map as MapInstance } from 'maplibre-gl'

import { positionOffset } from './positionOffset'
import { displayPoint, type Point } from './routeFeatures'
import type { PlannedMap, TrackingProgress } from '@/api/tracking'
import { moveMapSurface } from '@/maps/publicMap'
import { motionDuration } from '@/navigation/motion'
import { usePageShortcut } from '@/navigation/usePageShortcut'

export const ROUTE_PADDING_PX = 32
export const MAXIMUM_OVERVIEW_ZOOM = 14
const ENDPOINT_LABEL_CLEARANCE_PX = 16

interface CameraOptions {
  mapRef: RefObject<MapInstance | null>
  readyMap?: MapInstance
  route: PlannedMap
  progress?: TrackingProgress
  overlayExpanded: boolean
  failed: boolean
  revealed: boolean
}

/** Preserve a manual viewport through resize and fullscreen. Only the initial fit follows credits. */
export function useRouteCamera({
  mapRef,
  readyMap,
  route,
  progress,
  overlayExpanded,
  failed,
  revealed,
}: CameraOptions) {
  const mapFrame = useRef<HTMLDivElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const toggleControlsRef = useRef<HTMLDivElement>(null)
  const keepViewport = useRef(false)
  const creditsHeight = useRef(0)
  const [following, setFollowing] = useState(false)
  const longitude = progress?.position?.coordinates[0]
  const latitude = progress?.position?.coordinates[1]

  const preserveViewport = useCallback(() => {
    keepViewport.current = true
  }, [])

  const reserveCredits = useCallback(
    (map: MapInstance, height: number, revealedAlready: boolean) => {
      creditsHeight.current = height
      if (height) {
        mapFrame.current?.style.setProperty('--map-credits-height', `${String(height)}px`)
      }

      if (!revealedAlready && !keepViewport.current) {
        fitTrail(map, route.bounds as [Point, Point], height)
      }
    },
    [route],
  )

  const screen = useMapFullscreen(mapRef, preserveViewport, revealed, failed)
  const { fullscreen } = screen

  useEffect(() => {
    if (!following || !readyMap || longitude === undefined || latitude === undefined || failed) {
      return
    }

    const coordinates = displayPoint([longitude, latitude], route)

    return followPosition(
      readyMap,
      coordinates,
      overlayExpanded ? summaryRef.current : null,
      toggleControlsRef.current,
      mapRef,
    )
  }, [failed, readyMap, following, fullscreen, latitude, longitude, overlayExpanded, route, mapRef])

  useToggleSpace(toggleControlsRef, failed, fullscreen)

  function toggleFollowing() {
    preserveViewport()

    if (following) {
      mapRef.current?.stop()
    }

    setFollowing(!following)
  }

  function showWholeTrail() {
    const map = mapRef.current
    if (map) {
      setFollowing(false)
      preserveViewport()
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

  return {
    ...screen,
    mapFrame,
    summaryRef,
    toggleControlsRef,
    preserveViewport,
    reserveCredits,
    following,
    toggleFollowing,
    showWholeTrail,
  }
}

/** Move one canvas between hosts so fullscreen never starts a second map. */
function useMapFullscreen(
  mapRef: RefObject<MapInstance | null>,
  preserveViewport: () => void,
  revealed: boolean,
  failed: boolean,
) {
  const host = useRef<HTMLDivElement>(null)
  const fullscreenHost = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)

  function openFullscreen() {
    preserveViewport()
    setFullscreen(true)
  }

  usePageShortcut(
    'm',
    () => {
      if (!revealed) {
        return false
      }
      openFullscreen()
    },
    { enabled: !fullscreen && !failed },
  )

  useLayoutEffect(() => {
    const map = mapRef.current
    const target = fullscreen ? fullscreenHost.current : host.current
    if (map && target) {
      return moveMapSurface(map, target, fullscreen)
    }
  }, [fullscreen, mapRef])

  return {
    host,
    fullscreenHost,
    fullscreen,
    openFullscreen,
    closeFullscreen: () => {
      setFullscreen(false)
    },
  }
}

function followPosition(
  map: MapInstance,
  coordinates: Point,
  summary: HTMLElement | null,
  controls: HTMLElement | null,
  mapRef: RefObject<MapInstance | null>,
) {
  let previousTarget: { width: number; height: number; x: number; y: number } | undefined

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
    const [x, y] = offset

    if (previousTarget) {
      const sameSize = previousTarget.width === width && previousTarget.height === height
      const sameOffset = previousTarget.x === x && previousTarget.y === y

      if (sameSize && sameOffset) {
        return
      }
    }

    previousTarget = { width, height, x, y }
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
}

function useToggleSpace(
  toggleControlsRef: RefObject<HTMLDivElement | null>,
  failed: boolean,
  fullscreen: boolean,
) {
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
  }, [failed, fullscreen, toggleControlsRef])
}

function fitTrail(
  map: MapInstance,
  bounds: [Point, Point],
  creditsHeight: number,
  summary?: DOMRect,
  controls?: DOMRect,
  duration = 0,
) {
  const padding = {
    top: ROUTE_PADDING_PX,
    right: ROUTE_PADDING_PX,
    bottom: creditsHeight + ROUTE_PADDING_PX + ENDPOINT_LABEL_CLEARANCE_PX,
    left: ROUTE_PADDING_PX,
  }
  if (summary) {
    const viewport = map.getContainer().getBoundingClientRect()
    const [x, y] = positionOffset(viewport, summary, controls)
    // Shift the center of the fit rectangle while preserving edge clearance and
    // reserving enough space to fit the entire route.
    const clearWidth = viewport.width - padding.left - padding.right
    const clearHeight = viewport.height - padding.top - padding.bottom
    const horizontalRoom = Math.max(0, clearWidth - ROUTE_PADDING_PX)
    const verticalRoom = Math.max(0, clearHeight - ROUTE_PADDING_PX)

    const desiredHorizontal = 2 * x
    const desiredVertical = 2 * y + padding.bottom - padding.top
    const horizontal = Math.max(-horizontalRoom, Math.min(horizontalRoom, desiredHorizontal))
    const vertical = Math.max(-verticalRoom, Math.min(verticalRoom, desiredVertical))

    padding.left += Math.max(0, horizontal)
    padding.right += Math.max(0, -horizontal)
    padding.top += Math.max(0, vertical)
    padding.bottom += Math.max(0, -vertical)
  }

  map.fitBounds(bounds, { padding, maxZoom: MAXIMUM_OVERVIEW_ZOOM, duration, linear: true })
}
