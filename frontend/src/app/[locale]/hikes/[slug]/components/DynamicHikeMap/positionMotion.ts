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

    const forwardProgress = reverse ? 1 - progress : progress
    const weight = forwardProgress * totalWeight
    const leg = legAtWeight(legs, weight)

    return interpolate(leg, weight)
  }
}

export function stageCursor(lines: RouteLines, location: RouteLocation): StageCursor {
  const { line, edge, coordinates } = location
  const points = lines[line]
  const lastEdge = points.length - 2

  return {
    line,
    atStart: edge === 0 && samePoint(coordinates, points[0]),
    atEnd: edge === lastEdge && samePoint(coordinates, points[lastEdge + 1]),
  }
}

function precedes(left: RouteLocation, right: RouteLocation) {
  if (left.line === right.line) {
    return left.edge < right.edge
  }

  return left.line < right.line
}

function collectMotionLegs(lines: RouteLines, start: RouteLocation, end: RouteLocation) {
  const legs: MotionLeg[] = []
  let weight = 0

  for (let line = start.line; line <= end.line; line += 1) {
    const points = lines[line]
    const isStartLine = line === start.line
    const isEndLine = line === end.line
    const firstEdge = isStartLine ? start.edge : 0
    const lastEdge = isEndLine ? end.edge : points.length - 2

    for (let edge = firstEdge; edge <= lastEdge; edge += 1) {
      let origin = points[edge]
      if (isStartLine && edge === firstEdge) {
        origin = start.coordinates
      }

      let destination = points[edge + 1]
      if (isEndLine && edge === lastEdge) {
        destination = end.coordinates
      }

      const [startLongitude, startLatitude] = origin
      const [endLongitude, endLatitude] = destination
      const longitudeDelta = wrappedLongitude(endLongitude - startLongitude)
      const latitudeDelta = endLatitude - startLatitude

      // Latitude adjusts animation time only. Route distances in metres stay server-owned.
      const meanLatitude = (startLatitude + endLatitude) / 2
      const meanLatitudeRadians = (meanLatitude * Math.PI) / 180
      const scaledLongitude = longitudeDelta * Math.cos(meanLatitudeRadians)
      const legWeight = Math.hypot(scaledLongitude, latitudeDelta)
      const endWeight = weight + legWeight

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
  const legWeight = leg.endWeight - leg.startWeight
  const fraction = (weight - leg.startWeight) / legWeight

  const [originLongitude, originLatitude] = leg.origin
  const longitude = originLongitude + leg.longitudeDelta * fraction
  const latitude = originLatitude + leg.latitudeDelta * fraction

  return {
    line: leg.line,
    edge: leg.edge,
    coordinates: [longitude, latitude],
  }
}

function samePoint(left: RoutePoint, right: RoutePoint) {
  const [leftLongitude, leftLatitude] = left
  const [rightLongitude, rightLatitude] = right

  const longitudeGap = Math.abs(wrappedLongitude(leftLongitude - rightLongitude))
  const latitudeGap = Math.abs(leftLatitude - rightLatitude)

  return longitudeGap < ENDPOINT_TOLERANCE_DEGREES && latitudeGap < ENDPOINT_TOLERANCE_DEGREES
}

function wrappedLongitude(delta: number) {
  return delta - Math.round(delta / 360) * 360
}
