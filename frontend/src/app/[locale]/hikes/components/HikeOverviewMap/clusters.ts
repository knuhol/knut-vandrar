export type Pixel = { x: number; y: number }
export type MarkerSize = { width: number; height: number; cluster: number; gap: number }
export type Bounds = { left: number; right: number; top: number; bottom: number }
type Point<T> = Pixel & { item: T }
export type Cluster<T> = Pixel & { items: T[] }

export function markerFootprint<T>(cluster: Cluster<T>, size: MarkerSize): Bounds {
  const single = cluster.items.length === 1
  const halfWidth = (single ? size.width : size.cluster) / 2 + size.gap / 2
  const top = single ? size.height : size.cluster / 2
  const bottom = single ? size.gap : size.cluster / 2

  return {
    left: cluster.x - halfWidth,
    right: cluster.x + halfWidth,
    top: cluster.y - top - size.gap / 2,
    bottom: cluster.y + bottom + size.gap / 2,
  }
}

function groupOverlaps<T>(clusters: Cluster<T>[], size: MarkerSize) {
  const parents = clusters.map((_, index) => index)
  function find(index: number) {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]]
      index = parents[index]
    }
    return index
  }

  const sorted = clusters
    .map((cluster, index) => ({ index, box: markerFootprint(cluster, size) }))
    .sort((a, b) => a.box.left - b.box.left)
  let active: typeof sorted = []
  for (const entry of sorted) {
    active = active.filter(({ box }) => box.right > entry.box.left)
    for (const candidate of active) {
      if (candidate.box.bottom > entry.box.top && candidate.box.top < entry.box.bottom) {
        parents[find(entry.index)] = find(candidate.index)
      }
    }
    active.push(entry)
  }
  const groups = new Map<number, Cluster<T>[]>()
  for (const [index, cluster] of clusters.entries()) {
    const parent = find(index)
    const group = groups.get(parent) ?? []
    group.push(cluster)
    groups.set(parent, group)
  }

  return [...groups.values()]
}

export function markerClusters<T>(points: Point<T>[], size: MarkerSize): Cluster<T>[] {
  let clusters = points.map(({ x, y, item }) => ({ x, y, items: [item] }))
  // A newly formed count button can overlap another button or thumbnail.
  // Repeat on the displayed footprints until every resulting group fits.
  while (clusters.length > 1) {
    const groups = groupOverlaps(clusters, size)
    if (groups.length === clusters.length) {
      break
    }
    clusters = groups.map((group) => {
      const items = group.flatMap((cluster) => cluster.items)
      return {
        items,
        x: group.reduce((sum, cluster) => sum + cluster.x * cluster.items.length, 0) / items.length,
        y: group.reduce((sum, cluster) => sum + cluster.y * cluster.items.length, 0) / items.length,
      }
    })
  }

  return clusters
}
