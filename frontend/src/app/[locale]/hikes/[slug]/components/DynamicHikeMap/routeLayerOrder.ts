import type { LayerSpecification, Map } from 'maplibre-gl'

export const OVERNIGHT_CLUSTER = 'overnight-clusters'
export const OVERNIGHT_CLUSTER_COUNT = 'overnight-cluster-count'
export const OVERNIGHT_MARKERS = 'overnight-markers'
export const OVERNIGHT_LABELS = 'overnight-labels'
export const overnightInteractiveLayers = [OVERNIGHT_MARKERS, OVERNIGHT_LABELS, OVERNIGHT_CLUSTER]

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
  OVERNIGHT_CLUSTER,
  OVERNIGHT_CLUSTER_COUNT,
  OVERNIGHT_MARKERS,
  OVERNIGHT_LABELS,
] as const

type RouteLayer = (typeof routeLayerOrder)[number]

export function addRouteLayer(map: Map, layer: LayerSpecification & { id: RouteLayer }) {
  const index = routeLayerOrder.indexOf(layer.id)
  const before = routeLayerOrder.slice(index + 1).find((id) => map.getLayer(id))
  map.addLayer(layer, before)
}
