import type { Map as MapInstance } from 'maplibre-gl'

import type { MapHike } from '@/app/[locale]/hikes/components/HikeOverviewMap/HikeOverviewMap'
import {
  clusterPaint,
  positionMarkers,
  visibleClusters,
} from '@/app/[locale]/hikes/components/HikeOverviewMap/overviewMarkers'

function mapAt(longitude: number) {
  return {
    getCenter: () => ({ lng: longitude }),
    project: ([x, y]: number[]) => ({ x, y }),
    unproject: (coordinates: number[]) => ({ toArray: () => coordinates }),
  } as unknown as MapInstance
}

function hike(id: string, longitude: number, latitude = 20): MapHike {
  return {
    id,
    title: id,
    label: id,
    start: [longitude, latitude],
    category: 'day',
    chooserOrder: 0,
    preview: null,
  }
}

test('Hikes rings give each category its share of the total, including repeated categories', () => {
  const members = Array.from({ length: 5 }, (_, index) => hike(String(index), 0))
  expect(clusterPaint(members, new Set())).toBe(
    'conic-gradient(var(--color-hike-cluster-day) 0% 100%)',
  )
  members[1].category = 'multi_day'
  members[3].category = 'long_distance'
  expect(clusterPaint(members, new Set())).toBe(
    'conic-gradient(var(--color-hike-cluster-day) 0% 60%, var(--color-hike-cluster-multi-day) 60% 80%, var(--color-hike-cluster-long-distance) 80% 100%)',
  )
})

function viewport() {
  const view = document.createElement('div')
  view.style.setProperty('--marker-width', '16px')
  view.style.setProperty('--marker-height', '20px')
  view.style.setProperty('--cluster-size', '12px')
  view.style.setProperty('--marker-gap', '2px')
  view.getBoundingClientRect = () => new DOMRect(0, 0, 200, 80)

  return view
}

test('keeps partially visible clusters, including a start wrapped across the antimeridian', () => {
  const groups = visibleClusters(mapAt(100), viewport(), [
    hike('left', -20),
    hike('west', -21),
    hike('east', -139),
    hike('wrapped', -140),
    hike('north', 80, -21),
    hike('south', 80, 101),
  ])

  expect(groups.map(({ key, center }) => [key, center])).toEqual([
    ['left', [-20, 20]],
    ['wrapped', [220, 20]],
  ])
})

test('keeps cluster identity across input order and hides a marker once its center leaves the map', () => {
  const map = mapAt(100)
  const view = viewport()
  const items = [hike('b', 60), hike('a', 60)]
  const groups = visibleClusters(map, view, items)
  expect(groups[0].key).toBe('a_b')
  expect(visibleClusters(map, view, items.toReversed())[0].key).toBe(groups[0].key)

  const marker = document.createElement('button')
  view.append(marker)
  Object.defineProperties(view, { clientWidth: { value: 60 }, clientHeight: { value: 20 } })
  positionMarkers(map, view, groups)
  expect(marker.style.translate).toBe('60px 20px')
  expect(marker.style.visibility).toBe('')

  positionMarkers(map, view, [{ ...groups[0], center: [61, 20] }])
  expect(marker.style.visibility).toBe('hidden')
})
