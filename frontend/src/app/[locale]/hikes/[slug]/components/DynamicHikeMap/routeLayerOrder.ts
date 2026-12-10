import type { LayerSpecification, Map } from 'maplibre-gl'

// Keep stage lines and points over the trail and below both kinds of tracking markers.
const routeLayerOrder = [
  'outline',
  'remaining-outline',
  'remaining',
  'walked',
  'endpoint',
  'endpoint-loop-ring',
  'hike-stage-hit',
  'hike-stage-hover',
  'hike-stage-highlight',
  'hike-stage-boundaries',
  'hike-stage-endpoints',
  'hike-live-position',
  'overnight-clusters',
  'overnight-cluster-count',
  'overnight-markers',
  'overnight-labels',
] as const

type RouteLayer = (typeof routeLayerOrder)[number]

export function addRouteLayer(map: Map, layer: LayerSpecification & { id: RouteLayer }) {
  const index = routeLayerOrder.indexOf(layer.id)
  const before = routeLayerOrder.slice(index + 1).find((id) => map.getLayer(id))
  map.addLayer(layer, before)
}
