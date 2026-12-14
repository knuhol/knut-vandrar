import type { Feature, FeatureCollection, MultiLineString, Point } from 'geojson'

import type { StageCursor } from './positionMotion'
import type { PlannedMap } from '@/api/tracking'

const BOUNDARY_TOLERANCE_METRES = 15
const METRES_PER_DEGREE = 111_195

export type StagePoint = Feature<
  Point,
  { stage?: string; boundary?: string; line: number; end: boolean }
>

function sharedBoundary(point: number[], previous: number[]) {
  const [longitude, latitude] = point
  const [previousLongitude, previousLatitude] = previous

  const latitudeRadians = (previousLatitude * Math.PI) / 180
  const longitudeDelta = ((longitude - previousLongitude + 540) % 360) - 180
  const scaledLongitude = longitudeDelta * Math.cos(latitudeRadians)
  const latitudeDelta = latitude - previousLatitude

  const distanceMetres = Math.hypot(scaledLongitude, latitudeDelta) * METRES_PER_DEGREE

  return distanceMetres <= BOUNDARY_TOLERANCE_METRES
}

function trailEndpoint(point: number[], route: PlannedMap) {
  if (sharedBoundary(point, route.start)) {
    return route.circular ? 'loop' : 'start'
  }

  if (!route.circular && sharedBoundary(point, route.finish)) {
    return 'finish'
  }

  return undefined
}

export function stageFeatures(route: PlannedMap, routeLines: PlannedMap['lines']) {
  const data: FeatureCollection<MultiLineString> = {
    type: 'FeatureCollection',
    features: [],
  }
  const points: StagePoint[] = []
  const boundaryIds = new Map<string, string[]>()
  const seen = new Map<string, string>()
  const trailEndpoints = new Map<string, Set<string>>()
  let previousEnd: { point: number[]; id: string } | undefined

  for (const stage of route.stages ?? []) {
    const coordinates = routeLines.slice(stage.first_line, stage.last_line + 1)
    const [firstLine] = coordinates
    const lastLine = coordinates[coordinates.length - 1]
    const first = firstLine[0]
    const last = lastLine[lastLine.length - 1]

    data.features.push({
      type: 'Feature',
      properties: { stage: stage.track_id },
      geometry: { type: 'MultiLineString', coordinates },
    })

    const stageBoundaries = []
    for (const [index, point] of [first, last].entries()) {
      const end = index === 1
      const line = end ? stage.last_line : stage.first_line
      const kind = trailEndpoint(point, route)

      if (kind) {
        const ends = trailEndpoints.get(stage.track_id) ?? new Set<string>()
        ends.add(kind)
        trailEndpoints.set(stage.track_id, ends)
      } else {
        points.push({
          type: 'Feature',
          properties: { stage: stage.track_id, line, end },
          geometry: { type: 'Point', coordinates: point },
        })
      }

      // An exact match wins. Consecutive tracks can also share a slightly offset endpoint.
      const key = point.join(',')
      let existing = seen.get(key)
      const startsNewBoundary = !end && existing === undefined
      if (startsNewBoundary && previousEnd && sharedBoundary(point, previousEnd.point)) {
        existing = previousEnd.id
      }

      const id = existing ?? key
      seen.set(key, id)
      stageBoundaries.push(id)

      if (existing === undefined && !kind) {
        points.push({
          type: 'Feature',
          properties: { boundary: id, line, end },
          geometry: { type: 'Point', coordinates: point },
        })
      }

      if (end) {
        previousEnd = { point, id }
      }
    }

    boundaryIds.set(stage.track_id, stageBoundaries)
  }

  return { data, points, boundaryIds, trailEndpoints }
}

export function stagePointsForCursor(points: StagePoint[], cursor?: StageCursor) {
  return points.map(({ properties, ...point }) => {
    const beyondLine = cursor && cursor.line > properties.line
    const onLine = cursor && cursor.line === properties.line
    const reachedEndpoint = !properties.end || cursor?.atEnd
    const passed = Boolean(beyondLine || (onLine && reachedEndpoint))

    return { ...point, properties: { ...properties, passed } }
  })
}
