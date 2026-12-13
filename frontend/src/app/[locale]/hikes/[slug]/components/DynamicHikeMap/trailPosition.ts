import { useEffect, useState } from 'react'
import type { Map as MapInstance, GeoJSONSource } from 'maplibre-gl'

import { positionMotion, stageCursor, type RouteLocation, type StageCursor } from './positionMotion'
import { routeFeatures, ROUTE_SOURCE } from './routeFeatures'
import type { StagePoint } from './stageFeatures'
import type { PlannedMap, TrackingProgress } from '@/api/tracking'
import { motionDuration } from '@/navigation/motion'

type Trail = ReturnType<typeof createTrail>
type Paint = (location: RouteLocation | undefined, finished: boolean) => Promise<void> | undefined

/** A stage change becomes visible only after MapLibre paints its matching trail. */
export function useTrailPosition(trail: Trail | undefined, progress?: TrackingProgress) {
  const [painted, setPainted] = useState<{ trailId: symbol; cursor?: StageCursor }>()
  const longitude = progress?.position?.coordinates[0]
  const latitude = progress?.position?.coordinates[1]
  const line = progress?.position?.line
  const edge = progress?.position?.edge
  const finished = progress?.remaining === 0

  useEffect(() => {
    if (!trail) {
      return
    }

    const target =
      longitude !== undefined && latitude !== undefined && line !== undefined && edge !== undefined
        ? { line, edge, coordinates: [longitude, latitude] }
        : undefined

    return trail.track(target, finished, (cursor) => {
      setPainted({ trailId: trail.id, cursor })
    })
  }, [trail, finished, longitude, latitude, line, edge])

  return painted && painted.trailId === trail?.id ? painted.cursor : undefined
}

/** One renderer per map. A replacement fix starts from the last submitted frame. */
export function createTrail(
  map: MapInstance,
  route: PlannedMap,
  lines: PlannedMap['lines'],
  points: StagePoint[],
  completed: boolean,
) {
  let latest: ReturnType<typeof routeFeatures> | undefined
  let marker: RouteLocation | undefined
  let painted: StageCursor | undefined
  let disposed = false

  function data() {
    return latest ?? routeFeatures(route, lines, completed, points)
  }

  function track(
    target: RouteLocation | undefined,
    arrived: boolean,
    onPaint: (cursor?: StageCursor) => void,
  ) {
    if (disposed) {
      return
    }

    const finished = !route.tracking_only && arrived
    let pending: { cursor?: StageCursor } | undefined

    function publishCursor() {
      if (!pending || !map.isSourceLoaded(ROUTE_SOURCE)) {
        return
      }

      const { cursor } = pending
      pending = undefined

      if (
        painted?.line !== cursor?.line ||
        painted?.atEnd !== cursor?.atEnd ||
        painted?.atStart !== cursor?.atStart
      ) {
        painted = cursor
        onPaint(cursor)
      }
    }

    function paint(location: RouteLocation | undefined, atFinish: boolean) {
      marker = location
      pending = { cursor: location && stageCursor(route.lines, location) }
      latest = routeFeatures(route, lines, completed || atFinish, points, location)

      return map.getSource<GeoJSONSource>(ROUTE_SOURCE)?.setData(latest)
    }

    map.on('render', publishCursor)
    const durationMs = target ? motionDuration(map.getContainer(), '--duration-map-position') : 0
    const sample =
      marker && target && durationMs ? positionMotion(route.lines, marker, target) : undefined
    let cancel: (() => void) | undefined

    if (sample) {
      cancel = animatePosition(sample, durationMs, finished, paint, () => disposed)
    } else {
      void paint(target, finished)
    }

    return () => {
      cancel?.()
      map.off('render', publishCursor)
    }
  }

  return {
    id: Symbol('trail'),
    data,
    track,
    dispose: () => {
      disposed = true
    },
  }
}

/** Wait for each source update to settle before requesting another frame of this move. */
function animatePosition(
  sample: (progress: number) => RouteLocation,
  durationMs: number,
  finished: boolean,
  paint: Paint,
  disposed: () => boolean,
) {
  const startedAt = performance.now()
  let cancelled = false
  let frame = requestAnimationFrame(move)

  function schedule() {
    if (!cancelled && !disposed()) {
      frame = requestAnimationFrame(move)
    }
  }

  function move(now: number) {
    if (cancelled || disposed()) {
      return
    }

    const progress = Math.min((now - startedAt) / durationMs, 1)
    const eased = 1 - (1 - progress) ** 3
    const rendered = paint(sample(eased), progress === 1 && finished)

    if (progress === 1) {
      return
    }

    if (rendered) {
      void rendered.then(schedule, schedule)
    } else {
      schedule()
    }
  }

  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
  }
}
