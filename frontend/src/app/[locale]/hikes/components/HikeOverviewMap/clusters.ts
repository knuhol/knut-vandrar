export type Pixel = { x: number; y: number }
export type MarkerSize = { width: number; height: number; cluster: number; gap: number }
export type Bounds = { left: number; right: number; top: number; bottom: number }
export type LabelSide = 'left' | 'right' | 'above' | 'center'
type Point<T> = Pixel & { item: T; side?: LabelSide }
export type Cluster<T> = Pixel & { items: T[]; side?: LabelSide }

export const LABEL_CONNECTOR = 32

// Offset the name when it would obscure a small polygon or the route.
export function labelSide(
  shape: 'MultiLineString' | 'Polygon' | undefined,
  x: number,
  width: number,
  labelWidth: number,
  smallArea = false,
): LabelSide | undefined {
  if (!shape) {
    return undefined
  }
  if (shape === 'Polygon' && !smallArea) {
    return 'center'
  }
  const space = labelWidth + LABEL_CONNECTOR + 10
  if (width - x >= space) {
    return 'right'
  }

  return x >= space ? 'left' : 'above'
}

export function markerFootprint<T>(cluster: Cluster<T>, size: MarkerSize): Bounds {
  const single = cluster.items.length === 1
  const halfWidth = (single ? size.width : size.cluster) / 2 + size.gap / 2
  if (single && cluster.side) {
    const { x, y, side } = cluster
    const vertical = side === 'above'
    const halfHeight = size.height / 2
    let left = x - halfWidth
    let right = x + halfWidth
    if (side === 'right') {
      left = x - size.gap / 2
      right = x + LABEL_CONNECTOR + size.width + size.gap / 2
    } else if (side === 'left') {
      left = x - LABEL_CONNECTOR - size.width - size.gap / 2
      right = x + size.gap / 2
    }

    return {
      left,
      right,
      top: y - (vertical ? size.height + LABEL_CONNECTOR : halfHeight) - size.gap / 2,
      bottom: y + (vertical ? 0 : halfHeight) + size.gap / 2,
    }
  }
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
  let clusters: Cluster<T>[] = points.map(({ x, y, item, side }) => ({ x, y, items: [item], side }))
  // A newly formed count button can overlap another button or thumbnail.
  // Repeat on the displayed footprints until every resulting group fits.
  while (clusters.length > 1) {
    const groups = groupOverlaps(clusters, size)
    if (groups.length === clusters.length) {
      break
    }
    clusters = groups.map((group) => {
      if (group.length === 1) {
        return group[0]
      }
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
