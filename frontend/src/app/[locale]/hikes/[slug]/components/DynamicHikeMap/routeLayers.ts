import type { Map as MapInstance, Marker as PositionMarker } from 'maplibre-gl'

import styles from './RouteMap.module.scss'
import { displayPoint, ROUTE_SOURCE, type routeFeatures } from './routeFeatures'
import { addRouteLayer } from './routeLayerOrder'
import type { PlannedMap } from '@/api/tracking'

interface RemainingLayer {
  id: 'remaining' | 'remaining-outline'
  color: string
  width: number
}

export function addLayers(
  map: MapInstance,
  route: PlannedMap,
  data: ReturnType<typeof routeFeatures>,
  aborted: boolean,
) {
  map.addSource(ROUTE_SOURCE, { type: 'geojson', data })

  addTrailLines(map, route, aborted)
  addEndpointCircles(map, route, aborted)
}

function addTrailLines(map: MapInstance, route: PlannedMap, aborted: boolean) {
  const { tokens, overlay } = route
  const routeColor = tokens[overlay.routeColorToken]
  const outline = tokens[overlay.outlineColorToken]
  const endpoint = tokens[overlay.startColorToken]
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const
  const solidKinds = aborted ? ['walked'] : ['walked', 'remaining']
  addRouteLayer(map, {
    id: 'outline',
    source: ROUTE_SOURCE,
    type: 'line',
    layout,
    filter: ['in', ['get', 'kind'], ['literal', solidKinds]],
    paint: { 'line-color': outline, 'line-width': overlay.outlineWidth },
  })

  const remainingLayers: RemainingLayer[] = []
  if (aborted) {
    remainingLayers.push({ id: 'remaining-outline', color: outline, width: overlay.outlineWidth })
  }
  remainingLayers.push({ id: 'remaining', color: endpoint, width: overlay.routeWidth })

  for (const { id, color, width } of remainingLayers) {
    addRouteLayer(map, {
      id,
      source: ROUTE_SOURCE,
      type: 'line',
      layout,
      filter: ['==', ['get', 'kind'], 'remaining'],
      paint: {
        'line-color': color,
        'line-width': width,
        // Dash lengths are measured in line widths. Align the stroke and its outline.
        ...(aborted && {
          'line-dasharray': [
            'step',
            ['zoom'],
            ['literal', [2.5, 2.75].map((length) => (length * overlay.routeWidth) / width)],
            10,
            ['literal', [2.5, 4.5].map((length) => (length * overlay.routeWidth) / width)],
          ],
        }),
      },
    })
  }
  addRouteLayer(map, {
    id: 'walked',
    source: ROUTE_SOURCE,
    type: 'line',
    layout,
    filter: ['==', ['get', 'kind'], 'walked'],
    paint: { 'line-color': routeColor, 'line-width': overlay.routeWidth },
  })
}

function addEndpointCircles(map: MapInstance, route: PlannedMap, aborted: boolean) {
  const { tokens, overlay } = route
  const endpoint = tokens[overlay.startColorToken]
  const outline = tokens[overlay.outlineColorToken]

  addRouteLayer(map, {
    id: 'endpoint',
    source: ROUTE_SOURCE,
    type: 'circle',
    filter: ['in', ['get', 'kind'], ['literal', ['start', 'finish', 'loop']]],
    paint: {
      'circle-radius': [
        'case',
        ['==', ['get', 'kind'], 'finish'],
        overlay.markerRadius - 1,
        overlay.markerRadius,
      ],
      'circle-color': [
        'case',
        ['==', ['get', 'kind'], 'finish'],
        finishColor(route, aborted),
        endpoint,
      ],
      'circle-stroke-width': overlay.markerStrokeWidth,
      'circle-stroke-color': outline,
    },
  })
  if (route.circular) {
    addRouteLayer(map, {
      id: 'endpoint-loop-ring',
      source: ROUTE_SOURCE,
      type: 'circle',
      filter: ['==', ['get', 'kind'], 'loop'],
      paint: {
        'circle-radius':
          overlay.markerRadius + overlay.markerStrokeWidth + overlay.markerStrokeWidth / 2,
        'circle-color': 'transparent',
        'circle-stroke-width': overlay.markerStrokeWidth,
        'circle-stroke-color': finishColor(route, aborted),
      },
    })
  }
}

export function addEndpointLabels(
  map: MapInstance,
  Marker: typeof PositionMarker,
  route: PlannedMap,
  aborted: boolean,
  plannedFinish: (name: string) => string,
) {
  const { start, finish } = route.labels
  const loopLabel = route.circular ? finish : undefined
  const endpoints = [
    {
      point: route.start,
      name: start || loopLabel,
      color: route.tokens[route.overlay.startColorToken],
    },
  ]

  if (!route.circular) {
    let name = finish
    if (aborted && finish) {
      name = plannedFinish(finish)
    }

    endpoints.push({ point: route.finish, name, color: finishColor(route, aborted) })
  }

  const markers = endpoints.flatMap(({ point, name, color }) => {
    if (!name) {
      return []
    }
    const element = document.createElement('div')
    element.className = styles.endpointLabelAnchor
    const label = document.createElement('span')
    label.className = styles.endpointLabel
    label.textContent = name
    label.style.color = color
    element.append(label)
    const coordinates = displayPoint(point, route)
    const marker = new Marker({ element }).setLngLat(coordinates).addTo(map)

    return [{ marker, coordinates, label }]
  })
  function positionLabels() {
    const width = map.getCanvas().clientWidth
    for (const { coordinates, label } of markers) {
      const { x } = map.project(coordinates)
      const placeLeft = x > width / 2
      const room = placeLeft ? x : width - x
      const available = Math.max(0, Math.min(width, room))

      label.classList.toggle(styles.endpointLabelLeft, placeLeft)
      label.style.setProperty('--endpoint-label-space', `${String(available)}px`)
    }
  }
  map.on('move', positionLabels)
  map.on('resize', positionLabels)
  positionLabels()

  return () => {
    map.off('move', positionLabels)
    map.off('resize', positionLabels)
    for (const { marker } of markers) {
      marker.remove()
    }
  }
}

export function addStopMarker(map: MapInstance, Marker: typeof PositionMarker, route: PlannedMap) {
  if (!route.stop) {
    return undefined
  }

  const stopElement = document.createElement('div')
  stopElement.className = styles.stop
  stopElement.style.color = route.tokens[route.overlay.startColorToken]
  stopElement.style.setProperty(
    '--stop-outline-color',
    route.tokens[route.overlay.outlineColorToken],
  )
  stopElement.style.setProperty(
    '--stop-outline-width',
    `${String(route.overlay.markerStrokeWidth)}px`,
  )
  stopElement.append(document.createElement('span'))
  stopElement.setAttribute('aria-hidden', 'true')

  return new Marker({ element: stopElement })
    .setLngLat(displayPoint(route.stop.coordinates, route))
    .addTo(map)
}

function finishColor(route: PlannedMap, aborted: boolean) {
  return route.tokens[aborted ? route.overlay.startColorToken : 'orange-dark']
}
