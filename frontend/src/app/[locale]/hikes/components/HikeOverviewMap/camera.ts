import type { JumpToOptions, LngLatBoundsLike, Map as MapInstance } from 'maplibre-gl'

import { markerClusters, markerFootprint, type Bounds, type MarkerSize } from './clusters'

export type Start = [number, number]

export function projectStart(map: MapInstance, [longitude, latitude]: Start) {
  const wrapped = longitude + 360 * Math.round((map.getCenter().lng - longitude) / 360)
  return map.project([wrapped, latitude])
}

export function collectionBounds(points: Start[]): LngLatBoundsLike {
  const longitudes = points.map(([longitude]) => longitude).sort((a, b) => a - b)
  let gap = -1
  let west = longitudes[0]
  for (const [index, longitude] of longitudes.entries()) {
    const next = longitudes[index + 1] ?? longitudes[0] + 360
    if (next - longitude > gap) {
      gap = next - longitude
      west = longitudes[(index + 1) % longitudes.length]
    }
  }
  const latitudes = points.map(([, latitude]) => latitude)

  return [west, Math.min(...latitudes), west + 360 - gap, Math.max(...latitudes)]
}

function overlaps(first: Bounds, second: Bounds) {
  return (
    first.left < second.right &&
    first.right > second.left &&
    first.top < second.bottom &&
    first.bottom > second.top
  )
}

function inside(area: Bounds, box: Bounds) {
  return (
    box.left >= area.left &&
    box.right <= area.right &&
    box.top >= area.top &&
    box.bottom <= area.bottom
  )
}

function freeRegions(viewport: Bounds, obstacles: Bounds[]) {
  let regions = [viewport]
  for (const obstacle of obstacles) {
    const spaces = regions.flatMap((area) => {
      if (!overlaps(area, obstacle)) {
        return [area]
      }
      return [
        { ...area, right: obstacle.left },
        { ...area, left: obstacle.right },
        { ...area, bottom: obstacle.top },
        { ...area, top: obstacle.bottom },
      ].filter((space) => space.right > space.left && space.bottom > space.top)
    })
    regions = spaces.filter(
      (space, index) =>
        !spaces.some(
          (other, otherIndex) =>
            otherIndex !== index &&
            inside(other, space) &&
            (!inside(space, other) || otherIndex < index),
        ),
    )
  }

  return regions
}

function visibleAt(
  map: MapInstance,
  camera: JumpToOptions,
  points: Start[],
  width: number,
  height: number,
  viewport: Bounds,
  obstacles: Bounds[],
  size: MarkerSize,
) {
  if (camera.center === undefined || camera.zoom === undefined) {
    return false
  }
  const center = camera.center

  let longitude
  if (Array.isArray(center)) {
    longitude = center[0]
  } else if ('lng' in center) {
    longitude = center.lng
  } else {
    longitude = center.lon
  }

  const anchor = map.project(center)
  const scale = 2 ** (camera.zoom - map.getZoom())
  // The initial collection camera is flat and north-up. Project the candidate without
  // moving the real map, starting a tile load or triggering a cluster update.
  const projected = points.map(([lng, lat], index) => {
    const pixel = map.project([lng + 360 * Math.round((longitude - lng) / 360), lat])
    return {
      x: (pixel.x - anchor.x) * scale + width / 2,
      y: (pixel.y - anchor.y) * scale + height / 2,
      item: index,
    }
  })

  return markerClusters(projected, size).every((cluster) => {
    const box = markerFootprint(cluster, size)
    return inside(viewport, box) && obstacles.every((obstacle) => !overlaps(box, obstacle))
  })
}

export function fitCollection(
  map: MapInstance,
  points: Start[],
  viewportRect: DOMRect,
  panel: DOMRect | undefined,
  controls: DOMRect | undefined,
  credits: DOMRect | undefined,
  size: MarkerSize,
  bottomDocked: boolean,
) {
  const canvas = map.getContainer().getBoundingClientRect()
  const clearance = size.gap
  const inset = (r: DOMRect, expand = 0): Bounds => ({
    left: r.left - canvas.left - expand,
    right: r.right - canvas.left + expand,
    top: r.top - canvas.top - expand,
    bottom: r.bottom - canvas.top + expand,
  })
  const viewport = inset(viewportRect, -clearance)
  if (bottomDocked && panel) {
    viewport.bottom = Math.min(viewport.bottom, panel.top - canvas.top - clearance)
  }

  const obstacles = [bottomDocked ? undefined : panel, controls, credits].flatMap((element) =>
    element && element.width && element.height ? [inset(element, clearance)] : [],
  )
  const regions = freeRegions(viewport, obstacles)
  const bounds = collectionBounds(points)
  const single = markerFootprint({ x: 0, y: 0, items: [0] }, size)
  const group = markerFootprint({ x: 0, y: 0, items: [0, 1] }, size)
  const maximum = {
    left: Math.min(single.left, group.left),
    right: Math.max(single.right, group.right),
    top: Math.min(single.top, group.top),
    bottom: Math.max(single.bottom, group.bottom),
  }
  let best: JumpToOptions | undefined

  for (const area of regions) {
    const candidateAt = (fraction: number) => {
      const room = (axis: keyof Bounds) => group[axis] + (maximum[axis] - group[axis]) * fraction
      const left = area.left - room('left')
      const right = area.right - room('right')
      const top = area.top - room('top')
      const bottom = area.bottom - room('bottom')
      if (right <= left || bottom <= top) {
        return
      }

      return map.cameraForBounds(bounds, {
        padding: { left, right: canvas.width - right, top, bottom: canvas.height - bottom },
        maxZoom: 12,
      })
    }

    // Try the count-button footprint first. If individual thumbnails need more room,
    // find a tighter safe fit between the two known footprint sizes.
    const loose = candidateAt(0)
    if (!loose || (loose.zoom ?? 0) <= (best?.zoom ?? -Infinity)) {
      continue
    }
    if (visibleAt(map, loose, points, canvas.width, canvas.height, viewport, obstacles, size)) {
      best = loose
      continue
    }
    const safe = candidateAt(1)
    if (
      safe &&
      (safe.zoom ?? 0) > (best?.zoom ?? -Infinity) &&
      visibleAt(map, safe, points, canvas.width, canvas.height, viewport, obstacles, size)
    ) {
      best = safe
    }
    let nearest = 0
    let farthest = 1
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const fraction = (nearest + farthest) / 2
      const candidate = candidateAt(fraction)
      if (!candidate || (candidate.zoom ?? 0) <= (best?.zoom ?? -Infinity)) {
        farthest = fraction
        continue
      }
      if (
        visibleAt(map, candidate, points, canvas.width, canvas.height, viewport, obstacles, size)
      ) {
        best = candidate
        farthest = fraction
      } else {
        nearest = fraction
      }
    }
  }

  if (best) {
    map.jumpTo(best)
  }

  return best !== undefined
}
