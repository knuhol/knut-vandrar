import type { StyleSpecification, ExpressionSpecification, Map as MapInstance } from 'maplibre-gl'
import type { MapHike } from './HikeOverviewMap'

export function addLocationLayers(style: StyleSpecification, items: MapHike[]) {
  style.sources.locations = {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: items.flatMap(({ feature }, id) =>
        feature
          ? [
              {
                type: 'Feature' as const,
                id,
                properties: {
                  color: feature.geometry.type === 'Polygon' ? feature.surface : '#D97A00',
                },
                geometry: feature.geometry,
              },
            ]
          : [],
      ),
    },
  }
  const opacity: ExpressionSpecification = [
    'case',
    ['boolean', ['feature-state', 'visible'], false],
    ['case', ['boolean', ['feature-state', 'excluded'], false], 0.45, 1],
    0,
  ]
  const trail: ExpressionSpecification = ['==', ['geometry-type'], 'LineString']
  style.layers.push(
    {
      id: 'location-areas',
      type: 'fill',
      source: 'locations',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['*', opacity, 0.1],
      },
    },
    {
      id: 'location-casing',
      type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      source: 'locations',
      paint: {
        'line-color': '#FAF4E5',
        'line-width': ['case', trail, 6, 4],
        'line-opacity': opacity,
      },
    },
    {
      id: 'location-boundaries',
      type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      source: 'locations',
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['case', trail, 3, 2],
        'line-opacity': opacity,
      },
    },
    {
      id: 'location-trails',
      type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      source: 'locations',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-width': 16, 'line-opacity': 0 },
    },
  )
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
  const move = map.on('mousemove', ({ point }) => {
    map.getCanvas().style.cursor = target(point) ? 'pointer' : ''
  })

  return () => {
    click.unsubscribe()
    move.unsubscribe()
  }
}
