import type { Destination } from '@/api/locations'

export type Geometry = Required<NonNullable<Destination['geometry']>>
type Point = [number, number]

export function geometryBounds({ coordinates }: Geometry): [Point, Point] {
  let west = Infinity,
    east = -Infinity,
    north = -Infinity,
    south = Infinity
  for (const part of coordinates) {
    for (const [x, y] of part) {
      west = Math.min(west, x)
      east = Math.max(east, x)
      north = Math.max(north, y)
      south = Math.min(south, y)
    }
  }

  return [
    [west, south],
    [east, north],
  ]
}

export function labelPoint(geometry: Geometry, bounds: [Point, Point]): Point {
  const { coordinates } = geometry
  const [[west, south], [east, north]] = bounds
  const latitude = (north + south) / 2
  if (geometry.type === 'MultiLineString') {
    // Anchor on the actual trail, including disconnected multi-stage routes.
    const longitude = (west + east) / 2
    const factor = Math.cos((latitude * Math.PI) / 180)
    let distance = Infinity
    let closest: Point = [longitude, latitude]
    for (const part of coordinates) {
      for (const [x, y] of part) {
        const delta = Math.hypot((x - longitude) * factor, y - latitude)
        if (delta < distance) {
          distance = delta
          closest = [x, y]
        }
      }
    }

    return closest
  }
  // The midpoint of the widest interior interval stays inside concavities and avoids holes.
  const intersections: number[] = []
  for (const ring of coordinates) {
    for (let index = 1; index < ring.length; index++) {
      const [x, y] = ring[index - 1]
      const [nextX, nextY] = ring[index]
      if (y > latitude !== nextY > latitude) {
        intersections.push(x + ((nextX - x) * (latitude - y)) / (nextY - y))
      }
    }
  }
  intersections.sort((a, b) => a - b)
  let width = 0
  let center = (west + east) / 2
  for (let index = 1; index < intersections.length; index += 2) {
    const span = intersections[index] - intersections[index - 1]
    if (span > width) {
      width = span
      center = intersections[index] - span / 2
    }
  }

  return [center, latitude]
}
