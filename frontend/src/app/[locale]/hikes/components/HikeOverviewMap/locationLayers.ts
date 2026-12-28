import type { StyleSpecification, ExpressionSpecification, Map as MapInstance } from 'maplibre-gl'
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

export function bindLocations(
  map: MapInstance,
  items: MapHike[],
  visible: Set<string>,
  excluded: ReadonlySet<string>,
  select: (item: MapHike) => void,
  hover: (item?: MapHike) => void,
) {
  function target(point: { x: number; y: number }) {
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
  const move = map.on('mousemove', ({ point }) => {
    highlight(target(point))
  })
  const leave = map.on('mouseout', () => {
    highlight()
  })

  return () => {
    highlight()
    leave.unsubscribe()
    click.unsubscribe()
    move.unsubscribe()
  }
}
