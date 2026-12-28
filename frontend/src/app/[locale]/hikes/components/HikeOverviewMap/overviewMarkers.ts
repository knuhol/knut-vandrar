import type { Map as MapInstance } from 'maplibre-gl'

import { projectStart, projectedLabelSide } from './camera'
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
    // A route can cross the viewport even with its own label off screen.
    if (item.feature || (nearWidth && nearHeight)) {
      markers.push({
        x,
        y,
        item,
        side: projectedLabelSide(map, item, x, view.width, size),
      })
    }
  }

  return markerClusters(markers, size).map((cluster) => mapCluster(map, cluster))
}

function mapCluster(map: MapInstance, { x, y, items, side }: Cluster<MapHike>): MapCluster {
  return {
    side,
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
      if (cluster.side === 'center' || cluster.side === 'above') {
        // Keep the entire name on the map without moving the connector's anchor.
        marker.style.setProperty('--left-limit', `${String(8 - x)}px`)
        marker.style.setProperty('--right-limit', `${String(clientWidth - x - 8)}px`)
      }
      marker.style.translate = `${String(x)}px ${String(y)}px`
      marker.style.visibility =
        x < 0 || x > clientWidth || y < 0 || y > clientHeight ? 'hidden' : ''
    }
  }
}

const paints = {
  long_distance: 'var(--color-hike-cluster-long-distance)',
  multi_day: 'var(--color-hike-cluster-multi-day)',
  day: 'var(--color-hike-cluster-day)',
}

export function clusterPaint(hikes: MapHike[], excluded: ReadonlySet<string>) {
  const counts = new Map<string, number>()
  for (const hike of hikes) {
    const color = excluded.has(hike.id)
      ? '#A69A88'
      : (hike.feature?.color ?? (hike.category ? paints[hike.category] : 'var(--color-ink)'))
    counts.set(color, (counts.get(color) ?? 0) + 1)
  }
  let start = 0
  const segments = [...counts].map(([color, count]) => {
    const end = start + count
    const segment = `${color} ${String((start * 100) / hikes.length)}% ${String((end * 100) / hikes.length)}%`
    start = end

    return segment
  })

  return `conic-gradient(${segments.join(', ')})`
}
