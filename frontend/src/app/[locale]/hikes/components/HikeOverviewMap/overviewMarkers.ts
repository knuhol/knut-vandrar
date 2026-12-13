import type { Map as MapInstance } from 'maplibre-gl'

import { projectStart } from './camera'
import { markerClusters, type Cluster } from './clusters'
import type { MapHike } from './HikeOverviewMap'
import type { MarkerGroup } from './markerTransitions'

export type MapCluster = MarkerGroup<MapHike>

export function markerSize(element: HTMLElement) {
  const css = getComputedStyle(element)

  return {
    width: Number.parseFloat(css.getPropertyValue('--marker-width')),
    height: Number.parseFloat(css.getPropertyValue('--marker-height')),
    cluster: Number.parseFloat(css.getPropertyValue('--cluster-size')),
    gap: Number.parseFloat(css.getPropertyValue('--marker-gap')),
  }
}

// Keep one marker's width or height beyond the edge so a partial cluster can remain visible.
export function visibleClusters(map: MapInstance, container: HTMLElement, hikes: MapHike[]) {
  const view = container.getBoundingClientRect()
  const size = markerSize(container)
  const gutter = Math.max(size.width, size.height)
  const markers = []

  for (const item of hikes) {
    const { x, y } = projectStart(map, item.start)
    const nearWidth = x >= -gutter && x <= view.width + gutter
    const nearHeight = y >= -gutter && y <= view.height + gutter
    if (nearWidth && nearHeight) {
      markers.push({ x, y, item })
    }
  }

  return markerClusters(markers, size).map((cluster) => mapCluster(map, cluster))
}

function mapCluster(map: MapInstance, { x, y, items }: Cluster<MapHike>): MapCluster {
  return {
    center: map.unproject([x, y]).toArray(),
    items,
    key: items
      .map((item) => item.id)
      .sort()
      .join('_'),
  }
}

export function positionMarkers(
  map: MapInstance,
  layer: HTMLDivElement | null,
  clusters: MapCluster[],
) {
  if (!layer) {
    return
  }
  const { clientWidth, clientHeight } = layer
  for (const [index, cluster] of clusters.entries()) {
    const marker = layer.children.item(index) as HTMLElement | null
    if (marker) {
      const { x, y } = projectStart(map, cluster.center)
      marker.style.translate = `${String(x)}px ${String(y)}px`
      marker.style.visibility =
        x < 0 || x > clientWidth || y < 0 || y > clientHeight ? 'hidden' : ''
    }
  }
}
