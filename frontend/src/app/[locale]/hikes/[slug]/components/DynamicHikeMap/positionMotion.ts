import type { PlannedMap } from '@/api/tracking'

const ENDPOINT_TOLERANCE_DEGREES = 1e-10

type RouteLines = PlannedMap['lines']
type RoutePoint = RouteLines[number][number]
type MotionSampler = (progress: number) => RouteLocation

export type RouteLocation = { line: number; edge: number; coordinates: RoutePoint }
export type StageCursor = { line: number; atStart: boolean; atEnd: boolean }

interface MotionLeg {
  line: number
  edge: number
  origin: RoutePoint
  longitudeDelta: number
  latitudeDelta: number
  startWeight: number
  endWeight: number
}

/**
 * Sample a move along existing edges. Gaps between tracks take no animation time.
 * An empty move needs no animation. At completion keep the exact destination fix.
 */
export function positionMotion(
  lines: RouteLines,
  from: RouteLocation,
  to: RouteLocation,
): MotionSampler | undefined {
  const reverse = precedes(to, from)
  const [start, end] = reverse ? [to, from] : [from, to]
  const legs = collectMotionLegs(lines, start, end)
  const totalWeight = legs.at(-1)?.endWeight

  if (!totalWeight) {
    return undefined
  }

  return (progress) => {
    if (progress === 1) {
      return to
    }

    const weight = (reverse ? 1 - progress : progress) * totalWeight
    const leg = legAtWeight(legs, weight)

    return interpolate(leg, weight)
  }
}

export function stageCursor(lines: RouteLines, location: RouteLocation): StageCursor {
  const points = lines[location.line]
  const { line, edge, coordinates } = location

  return {
    line,
    atStart: edge === 0 && samePoint(coordinates, points[0]),
    atEnd: edge === points.length - 2 && samePoint(coordinates, points[points.length - 1]),
  }
}

function precedes(left: RouteLocation, right: RouteLocation) {
  return left.line < right.line || (left.line === right.line && left.edge < right.edge)
}

function collectMotionLegs(lines: RouteLines, start: RouteLocation, end: RouteLocation) {
  const legs: MotionLeg[] = []
  let weight = 0

  for (let line = start.line; line <= end.line; line += 1) {
    const points = lines[line]
    const firstEdge = line === start.line ? start.edge : 0
    const lastEdge = line === end.line ? end.edge : points.length - 2

    for (let edge = firstEdge; edge <= lastEdge; edge += 1) {
      const origin = line === start.line && edge === start.edge ? start.coordinates : points[edge]
      const destination =
        line === end.line && edge === end.edge ? end.coordinates : points[edge + 1]
      const longitudeDelta = wrappedLongitude(destination[0] - origin[0])
      const latitudeDelta = destination[1] - origin[1]
      // Latitude adjusts animation time only. Route distances in metres stay server-owned.
      const meanLatitudeRadians = ((origin[1] + destination[1]) * Math.PI) / 360
      const endWeight =
        weight + Math.hypot(longitudeDelta * Math.cos(meanLatitudeRadians), latitudeDelta)

      if (endWeight > weight) {
        legs.push({
          line,
          edge,
          origin,
          longitudeDelta,
          latitudeDelta,
          startWeight: weight,
          endWeight,
        })
        weight = endWeight
      }
    }
  }

  return legs
}

function legAtWeight(legs: MotionLeg[], weight: number) {
  let low = 0
  let high = legs.length - 1

  // At an exact boundary, finish the previous leg before jumping to the next track.
  while (low < high) {
    const middle = Math.floor((low + high) / 2)

    if (weight > legs[middle].endWeight) {
      low = middle + 1
    } else {
      high = middle
    }
  }

  return legs[low]
}

function interpolate(leg: MotionLeg, weight: number): RouteLocation {
  const fraction = (weight - leg.startWeight) / (leg.endWeight - leg.startWeight)

  return {
    line: leg.line,
    edge: leg.edge,
    coordinates: [
      leg.origin[0] + leg.longitudeDelta * fraction,
      leg.origin[1] + leg.latitudeDelta * fraction,
    ],
  }
}

function samePoint(left: RoutePoint, right: RoutePoint) {
  return (
    Math.abs(wrappedLongitude(left[0] - right[0])) < ENDPOINT_TOLERANCE_DEGREES &&
    Math.abs(left[1] - right[1]) < ENDPOINT_TOLERANCE_DEGREES
  )
}

function wrappedLongitude(delta: number) {
  return delta - Math.round(delta / 360) * 360
}
