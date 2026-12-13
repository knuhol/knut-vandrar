import { stageCursor, type RouteLocation } from './positionMotion'
import { stagePointsForCursor, type StagePoint } from './stageFeatures'
import type { PlannedMap } from '@/api/tracking'

export const ROUTE_SOURCE = 'hike-route'
export type Point = [number, number]
type Lines = PlannedMap['lines']

/** Project into the same wrapped world as the route bounds without modifying the GPX. */
export function displayPoint(point: number[], route: PlannedMap): Point {
  const [longitude, latitude] = point
  const [[west], [east]] = route.bounds
  const center = (west + east) / 2
  const delta = longitude - center

  if (Math.abs(delta) <= 180) {
    return [longitude, latitude]
  }

  // JavaScript remainders can be negative for points west of this world.
  const shifted = (delta + 180) % 360
  const wrapped = (shifted + 360) % 360

  return [center + wrapped - 180, latitude]
}

export function routeFeatures(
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
      const nextVertex = trailPosition.edge + 1

      walked.push([...line.slice(0, nextVertex), point])
      remaining.push([point, ...line.slice(nextVertex)])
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

  const cursor = trailPosition ? stageCursor(route.lines, trailPosition) : undefined

  return {
    type: 'FeatureCollection' as const,
    features: [
      lines('remaining', remaining),
      lines('walked', [...walked, ...(route.connections ?? [])]),
      point(route.circular ? 'loop' : 'start', route.start),
      ...(route.circular ? [] : [point('finish', route.finish)]),
      ...(position ? [point('position', position.coordinates)] : []),
      ...stagePointsForCursor(stagePoints, cursor),
    ],
  }
}
