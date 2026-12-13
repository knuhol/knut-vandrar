import 'server-only'

import countries from './countries.json'
import regions from './regions.json'

export type GeographicPoint = readonly number[]
type Ring = GeographicPoint[]
type Bounds = { left: number; top: number; right: number; bottom: number }
type Region = { names: Partial<Record<string, string>>; designation: string; rings: Ring[] }

const countryRings: Record<string, Ring[] | undefined> = countries
const regionRings: Record<string, Region[] | undefined> = regions
const WIDTH = 280
const HEIGHT = 214

function bounds(rings: Ring[], points: GeographicPoint[] = []): Bounds {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const ring of [...rings, points]) {
    for (const [x, y] of ring) {
      box.left = Math.min(box.left, x)
      box.top = Math.min(box.top, y)
      box.right = Math.max(box.right, x)
      box.bottom = Math.max(box.bottom, y)
    }
  }

  return box
}

function contains(ring: Ring, [x, y]: GeographicPoint) {
  let inside = false
  let [previousX, previousY] = ring.at(-1) ?? []
  for (const [currentX, currentY] of ring) {
    if (
      currentY > y !== previousY > y &&
      x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX
    ) {
      inside = !inside
    }
    previousX = currentX
    previousY = currentY
  }

  return inside
}

function includesPoint(rings: Ring[], point: GeographicPoint) {
  return rings.filter((ring) => contains(ring, point)).length % 2 === 1
}

function intersects(first: Bounds, second: Bounds, margin = 0) {
  return (
    first.left - margin < second.right &&
    first.right + margin > second.left &&
    first.top - margin < second.bottom &&
    first.bottom + margin > second.top
  )
}

const geography = Object.entries(countryRings).flatMap(([code, rings]) =>
  rings?.length ? [{ code, rings: rings.map((ring) => ({ ring, box: bounds([ring]) })) }] : [],
)

function mainland(rings: Ring[], points: GeographicPoint[]) {
  const anchored = rings.filter((ring) => points.some((point) => contains(ring, point)))
  const main =
    anchored.length > 0
      ? anchored
      : [...rings]
          .map((ring) => {
            const box = bounds([ring])
            return { ring, extent: (box.right - box.left) * (box.bottom - box.top) }
          })
          .sort((a, b) => b.extent - a.extent)
          .slice(0, 1)
          .map(({ ring }) => ring)
  const box = bounds(main)

  return rings.filter((ring) => intersects(box, bounds([ring]), 0.8))
}

export function locatorArtwork(codes: string[], points: GeographicPoint[]) {
  const known =
    codes.length > 0
      ? codes
      : geography.flatMap(({ code, rings }) =>
          points.some((point) =>
            includesPoint(
              rings.map(({ ring }) => ring),
              point,
            ),
          )
            ? [code]
            : [],
        )
  const mainRings = known.flatMap((code) => mainland(countryRings[code] ?? [], points))
  if (mainRings.length === 0) {
    return null
  }

  const fit = bounds(mainRings, points)
  const centerX = (fit.left + fit.right) / 2
  const centerY = (fit.top + fit.bottom) / 2
  const longitudeScale = Math.max(0.25, Math.cos((centerY * Math.PI) / 180))
  const scale = Math.min(
    (WIDTH * 0.72) / Math.max(0.3, (fit.right - fit.left) * longitudeScale),
    (HEIGHT * 0.76) / Math.max(0.3, fit.bottom - fit.top),
  )
  // Single-country silhouettes sit beneath the right-aligned county and country labels.
  const halfWidth = ((fit.right - fit.left) * longitudeScale * scale) / 2
  const preferredX = WIDTH * (known.length === 1 ? 0.745 : 0.68)
  const mapX = Math.min(preferredX, WIDTH - halfWidth - 14)
  const mapY = HEIGHT * 0.52
  const project = ([x, y]: GeographicPoint) => [
    Math.round((mapX + (x - centerX) * longitudeScale * scale) * 10) / 10,
    Math.round((mapY - (y - centerY) * scale) * 10) / 10,
  ]
  const path = (rings: Ring[]) =>
    rings.map((ring) => `M${ring.map((point) => project(point).join(',')).join('L')}Z`).join('')
  const regional = known.length < 4
  const administrative = regional ? known.flatMap((code) => regionRings[code] ?? []) : []
  const selectedRegions = administrative.filter(({ rings }) =>
    points.some((point) => includesPoint(rings, point)),
  )
  const markers = points.map((point) => project(point))

  return {
    width: WIDTH,
    height: HEIGHT,
    codes: known,
    regional,
    region: selectedRegions.length === 1 ? selectedRegions[0] : undefined,
    countries: path(mainRings),
    boundaries: path(administrative.flatMap(({ rings }) => rings)),
    highlights: path(regional ? selectedRegions.flatMap(({ rings }) => rings) : mainRings),
    markers: markers.filter(
      ([x, y], index) => !markers.slice(0, index).some(([px, py]) => px === x && py === y),
    ),
  }
}
