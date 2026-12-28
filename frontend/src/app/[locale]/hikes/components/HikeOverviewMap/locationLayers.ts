import type { StyleSpecification, ExpressionSpecification, Map as MapInstance } from 'maplibre-gl'
import type { RefObject } from 'react'
import { projectStart } from './camera'
import type { MapHike } from './HikeOverviewMap'

export function locationSource(item: MapHike) {
  return item.feature?.geometry.type === 'Polygon' ? 'location-polygons' : 'locations'
}

export function addLocationLayers(style: StyleSpecification, items: MapHike[]) {
  // MapLibre simplifies per zoom in tile pixels. Keep route precision and stored boundaries intact.
  const sources = ['location-polygons', 'locations']
  for (const source of sources) {
    style.sources[source] = {
      type: 'geojson',
      ...(source === 'location-polygons' ? { tolerance: 1.1 } : {}),
      data: {
        type: 'FeatureCollection',
        features: items.flatMap((item, id) => {
          const { feature } = item
          if (!feature || locationSource(item) !== source) {
            return []
          }

          return [
            {
              type: 'Feature' as const,
              id,
              properties: {
                color: feature.geometry.type === 'Polygon' ? feature.surface : '#D97A00',
              },
              geometry: feature.geometry,
            },
          ]
        }),
      },
    }
  }
  const opacity: ExpressionSpecification = [
    'case',
    ['boolean', ['feature-state', 'visible'], false],
    ['case', ['boolean', ['feature-state', 'excluded'], false], 0.45, 1],
    0,
  ]
  const hover: ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false]
  style.layers.push({
    id: 'location-areas',
    type: 'fill',
    source: 'location-polygons',
    paint: {
      'fill-color': ['get', 'color'],
      'fill-opacity': ['*', opacity, ['case', hover, 0.18, 0.1]],
    },
  })
  for (const source of sources) {
    const trail = source === 'locations'
    style.layers.push(
      {
        id: source + '-casing',
        type: 'line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        source,
        paint: {
          'line-color': '#FAF4E5',
          'line-width': ['+', trail ? 7 : 4, ['case', hover, 1, 0]],
          'line-opacity': opacity,
        },
      },
      {
        id: source + '-boundaries',
        type: 'line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        source,
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['+', trail ? 4 : 2, ['case', hover, 1, 0]],
          'line-opacity': opacity,
        },
      },
    )
  }
  style.layers.push({
    id: 'location-trails',
    type: 'line',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    source: 'locations',
    paint: { 'line-width': 16, 'line-opacity': 0 },
  })
}

export function hitLocation(candidates: MapHike[], excluded: ReadonlySet<string>) {
  let area: MapHike | undefined
  for (const item of candidates) {
    if (excluded.has(item.id) || !item.feature) {
      continue
    }
    if (item.feature.geometry.type === 'MultiLineString') {
      return item
    }
    if (!area || item.feature.area > (area.feature?.area ?? 0)) {
      area = item
    }
  }

  return area
}

type Pixel = { x: number; y: number }

// Clip one ring to a viewport edge. Opposite signs locate the crossing on the segment.
function clip(ring: Pixel[], distance: (point: Pixel) => number) {
  const result: Pixel[] = []
  let previous = ring[ring.length - 1]
  for (const point of ring) {
    const from = distance(previous)
    const to = distance(point)
    if (from >= 0 !== to >= 0) {
      const t = from / (from - to)
      result.push({
        x: previous.x + t * (point.x - previous.x),
        y: previous.y + t * (point.y - previous.y),
      })
    }
    if (to >= 0) {
      result.push(point)
    }
    previous = point
  }

  return result
}

export function coversMostOfMap(map: MapInstance, rings: number[][][], viewport: DOMRect) {
  // The inline canvas extends behind the header. Clip to the visible frame in map pixels.
  const canvas = map.getCanvas().getBoundingClientRect()
  const left = viewport.left - canvas.left
  const top = viewport.top - canvas.top
  const { width, height } = viewport
  let area = 0
  for (const [index, ring] of rings.entries()) {
    let visible: Pixel[] = ring.map(([lng, lat]) => projectStart(map, [lng, lat]))
    visible = clip(visible, (p) => p.x - left)
    visible = clip(visible, (p) => left + width - p.x)
    visible = clip(visible, (p) => p.y - top)
    visible = clip(visible, (p) => top + height - p.y)

    // Signed shoelace area handles concave rings. Holes subtract regardless of winding.
    let twiceArea = 0
    let previous = visible[visible.length - 1]
    for (const point of visible) {
      twiceArea += previous.x * point.y - point.x * previous.y
      previous = point
    }
    area += ((index === 0 ? 1 : -1) * Math.abs(twiceArea)) / 2
  }

  return area >= width * height * 0.75
}

export function bindLocations(
  map: MapInstance,
  items: MapHike[],
  visible: Set<string>,
  excluded: ReadonlySet<string>,
  select: (item: MapHike) => void,
  hover: (item?: MapHike) => void,
  pointer: RefObject<Pixel | null>,
) {
  function target(point: Pixel) {
    const hits = map.queryRenderedFeatures([point.x, point.y], {
      layers: ['location-areas', 'location-trails'],
    })
    return hitLocation(
      hits.flatMap((hit) => {
        const item = items[Number(hit.id)]
        return visible.has(item.id) ? [item] : []
      }),
      excluded,
    )
  }
  const click = map.on('click', ({ point }) => {
    const item = target(point)
    if (item) {
      select(item)
    }
  })
  const canvas = map.getCanvas()
  function highlight(item?: MapHike) {
    canvas.style.cursor = item ? 'pointer' : ''
    hover(item)
  }
  // MapLibre pauses its mousemove events during drags. Keep the final pointer position
  // without running hit tests on every frame of a pan or zoom.
  function move(event: MouseEvent) {
    pointer.current = { x: event.clientX, y: event.clientY }
    if (!map.isMoving()) {
      highlight(target({ x: event.offsetX, y: event.offsetY }))
    }
  }
  const leave = map.on('mouseout', () => {
    pointer.current = null
    highlight()
  })
  // Clusters are rebound after camera and viewport changes, even for a stationary mouse.
  if (pointer.current && canvas.matches(':hover')) {
    const rect = canvas.getBoundingClientRect()
    highlight(target({ x: pointer.current.x - rect.left, y: pointer.current.y - rect.top }))
  }
  // Moving the canvas out of fullscreen re-enters it without a mousemove.
  canvas.addEventListener('mouseenter', move)
  canvas.addEventListener('mousemove', move)

  return () => {
    canvas.removeEventListener('mouseenter', move)
    canvas.removeEventListener('mousemove', move)
    leave.unsubscribe()
    click.unsubscribe()
  }
}
