import type { Feature, FeatureCollection, MultiLineString, Point } from 'geojson'

import type { StageCursor } from './positionMotion'
import type { PlannedMap } from '@/api/tracking'

const boundaryToleranceMetres = 15

export type StagePoint = Feature<
  Point,
  { stage?: string; boundary?: string; line: number; end: boolean }
>

function sharedBoundary(point: number[], previous: number[]) {
  const scale = Math.cos((previous[1] * Math.PI) / 180)
  return (
    Math.hypot((((point[0] - previous[0] + 540) % 360) - 180) * scale, point[1] - previous[1]) *
      111_195 <=
    boundaryToleranceMetres
  )
}

export function stageFeatures(route: PlannedMap, routeLines: number[][][]) {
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
    const first = coordinates[0][0]
    const lastLine = coordinates[coordinates.length - 1]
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
      const kind = sharedBoundary(point, route.start)
        ? route.circular
          ? 'loop'
          : 'start'
        : !route.circular && sharedBoundary(point, route.finish)
          ? 'finish'
          : undefined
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
      const key = point.join(',')
      const existing =
        seen.get(key) ??
        (index === 0 && previousEnd && sharedBoundary(point, previousEnd.point)
          ? previousEnd.id
          : undefined)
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
      if (index === 1) {
        previousEnd = { point, id }
      }
    }
    boundaryIds.set(stage.track_id, stageBoundaries)
  }
  return { data, points, boundaryIds, trailEndpoints }
}

export function stagePointsForCursor(points: StagePoint[], cursor?: StageCursor) {
  return points.map(({ properties, ...point }) => ({
    ...point,
    properties: {
      ...properties,
      passed: Boolean(
        cursor &&
        (cursor.line > properties.line ||
          (cursor.line === properties.line && (!properties.end || cursor.atEnd))),
      ),
    },
  }))
}
