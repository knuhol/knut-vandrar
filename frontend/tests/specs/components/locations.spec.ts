import type { Map as MapInstance, StyleSpecification } from 'maplibre-gl'
import { fitCollection } from '@/app/[locale]/hikes/components/HikeOverviewMap/camera'
import { labelSide, markerClusters } from '@/app/[locale]/hikes/components/HikeOverviewMap/clusters'
import { geometryBounds, labelPoint, type Geometry } from '@/locations/geometry'
import { locationId, locationSlug } from '@/locations/routes'
import type { MapHike } from '@/app/[locale]/hikes/components/HikeOverviewMap/HikeOverviewMap'
import {
  coversMostOfMap,
  hitLocation,
  addLocationLayers,
  locationSource,
} from '@/app/[locale]/hikes/components/HikeOverviewMap/locationLayers'
import { clusterPaint } from '@/app/[locale]/hikes/components/HikeOverviewMap/overviewMarkers'

const area: Geometry = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ],
    [
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
      [2, 2],
    ],
  ],
}
const trail: Geometry = {
  type: 'MultiLineString',
  coordinates: [
    [
      [0, 0],
      [0, 1],
    ],
    [
      [2, 2],
      [5, 7],
    ],
  ],
}
function marker(id: string, geometry: Geometry, size = 0): MapHike {
  const bounds = geometryBounds(geometry)
  return {
    id,
    title: id,
    label: id,
    start: labelPoint(geometry, bounds),
    category: null,
    chooserOrder: 0,
    preview: null,
    feature: {
      geometry,
      bounds,
      surface: 'green',
      area: size,
      color: geometry.type === 'Polygon' ? 'green' : 'orange',
    },
  }
}
test('uses the entire trail and places an area label outside its interior hole', () => {
  expect(geometryBounds(trail)).toEqual([
    [0, 0],
    [5, 7],
  ])
  expect(labelPoint(area, geometryBounds(area))).toEqual([1, 5])
  expect(labelPoint(trail, geometryBounds(trail))).toEqual([2, 2])
})
test('isolates screen-space polygon simplification from trails and keeps hit IDs aligned', () => {
  const style: StyleSpecification = { version: 8, sources: {}, layers: [] }
  const path = marker('path', trail)
  const park = marker('area', area)
  addLocationLayers(style, [path, park])
  const polygons = style.sources[locationSource(park)]
  const routes = style.sources[locationSource(path)]
  expect(polygons).toMatchObject({
    tolerance: 1.1,
    data: { features: [{ id: 1, geometry: area }] },
  })
  expect(routes).not.toHaveProperty('tolerance')
  expect(routes).toMatchObject({ data: { features: [{ id: 0, geometry: trail }] } })
})

test('polygon hover switches at three quarters of the visible frame, independent of total area', () => {
  const map = {
    getCenter: () => ({ lng: 0 }),
    getCanvas: () => ({ getBoundingClientRect: () => new DOMRect(0, 0, 100, 100) }),
    project: ([x, y]: number[]) => ({ x, y }),
  } as unknown as MapInstance
  const inline = new DOMRect(0, 20, 100, 80)
  const fullscreen = new DOMRect(0, 0, 100, 100)
  const ring = (edge: number) => [
    [-50, 20],
    [edge, 20],
    [edge, 110],
    [-50, 110],
    [-50, 20],
  ]
  expect(coversMostOfMap(map, [ring(74.99)], inline)).toBe(false)
  expect(coversMostOfMap(map, [ring(75)], inline)).toBe(true)
  expect(coversMostOfMap(map, [ring(75)], fullscreen)).toBe(false)
  expect(coversMostOfMap(map, [ring(130)], inline)).toBe(true)

  // Both outlines span the entire viewport, but neither fills three quarters of it.
  const notch = [
    [0, 0],
    [100, 0],
    [100, 40],
    [40, 40],
    [40, 100],
    [0, 100],
    [0, 0],
  ]
  expect(coversMostOfMap(map, [notch], fullscreen)).toBe(false)
  const hole = [
    [30, 30],
    [90, 30],
    [90, 90],
    [30, 90],
    [30, 30],
  ]
  expect(coversMostOfMap(map, [ring(130), hole], inline)).toBe(false)
  expect(coversMostOfMap(map, [ring(130), hole.toReversed()], inline)).toBe(false)
})

test('the initial phone fit keeps clusters clear of the separate Places control', () => {
  const canvas = new DOMRect(0, 0, 375, 812)
  const places = new DOMRect(323, 488, 44, 66)
  const jumpTo = jest.fn()
  // At the wider fit a cluster projects onto Places. A larger right inset shifts it left.
  const map = {
    getContainer: () => ({ getBoundingClientRect: () => canvas }),
    getZoom: () => 0,
    project: ([x, y]: number[]) => ({ x, y }),
    cameraForBounds: (_bounds: unknown, { padding }: { padding: { right: number } }) => ({
      center: [padding.right > 60 ? 65 : 0, 0],
      zoom: padding.right > 60 ? -0.1 : 0,
    }),
    jumpTo,
  } as unknown as MapInstance
  const items = ['a', 'b'].map((id): MapHike => ({ ...marker(id, trail), start: [155, 102] }))
  const fit = (toggle?: DOMRect) =>
    fitCollection(
      map,
      items,
      new DOMRect(0, 69, 375, 743),
      new DOMRect(8, 566, 359, 198),
      [new DOMRect(323, 77, 44, 148), toggle, new DOMRect(0, 772, 375, 40)],
      { width: 96, height: 29, gap: 6, cluster: 44 },
      true,
    )
  expect(fit()).toBe(true)
  expect(jumpTo).toHaveBeenLastCalledWith({ center: [0, 0], zoom: 0 })
  expect(fit(places)).toBe(true)
  expect(jumpTo).toHaveBeenLastCalledWith({ center: [65, 0], zoom: -0.1 })
})

test('overlap selection prioritizes eligible trails, then the greatest geographic area', () => {
  const large = marker('large', area, 10),
    small = marker('small', area, 5),
    path = marker('path', trail)
  const hits = [small, large, path]
  expect(hitLocation(hits, new Set())).toBe(path)
  expect(hitLocation(hits, new Set(['path']))).toBe(large)
  expect(hitLocation(hits, new Set(['path', 'large']))).toBe(small)
  expect(hitLocation(hits, new Set(['path', 'large', 'small']))).toBeUndefined()
})
test('cluster arcs include every filtered member in a single warm-stone segment', () => {
  const members = [marker('a', trail), marker('b', area), marker('c', trail), marker('d', area)]
  expect(clusterPaint([...members, marker('e', trail)], new Set(['b', 'd']))).toBe(
    'conic-gradient(orange 0% 60%, #A69A88 60% 100%)',
  )
})
test('localized names can change without losing the destination identity', () => {
  const id = 'aa010000-0000-4000-8000-000000000001'
  expect(locationSlug({ name: 'Český les / Åsen', id })).toBe('cesky-les-asen-' + id)
  expect(locationId('old-name-' + id)).toBe(id)
  expect(locationId(id + '-invalid')).toBeUndefined()
})

test('clusters a trail and area whose labels overlap on one side of the route', () => {
  const size = { width: 222, height: 56, cluster: 44, gap: 6 }
  const points = [
    { x: 480, y: 360, item: 'trail', side: labelSide('MultiLineString', 480, 1280, size.width) },
    { x: 718, y: 360, item: 'area', side: labelSide('Polygon', 718, 1280, size.width) },
  ]
  expect(markerClusters(points, size)).toHaveLength(1)
  expect(markerClusters([{ ...points[0], x: 330 }, points[1]], size)).toHaveLength(2)
  const separate = { ...points[0], x: 80 }
  expect(markerClusters([...points, separate], size).at(-1)?.side).toBe('right')
  expect(labelSide('Polygon', 480, 1280, size.width, true)).toBe('right')
  expect(labelSide('MultiLineString', 1160, 1280, size.width)).toBe('left')
  expect(labelSide('MultiLineString', 190, 375, size.width)).toBe('above')
})
