import type { LayerSpecification, Map } from 'maplibre-gl'

import { addRouteLayer } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/routeLayerOrder'

test('keeps stage lines and markers below live and overnight markers when stages load later', () => {
  const order: string[] = []
  const map = {
    getLayer: (id: string) => order.find((layer) => layer === id),
    addLayer: ({ id }: LayerSpecification, before?: string) => {
      order.splice(before ? order.indexOf(before) : order.length, 0, id)
    },
  } as unknown as Map

  addRouteLayer(map, { id: 'walked', type: 'line', source: 'hike-route' })
  addRouteLayer(map, { id: 'hike-live-position', type: 'symbol', source: 'hike-route' })
  addRouteLayer(map, { id: 'overnight-markers', type: 'symbol', source: 'overnight-stays' })
  addRouteLayer(map, { id: 'hike-stage-highlight', type: 'line', source: 'hike-stages' })
  addRouteLayer(map, { id: 'hike-stage-endpoints', type: 'circle', source: 'hike-route' })

  expect(order).toEqual([
    'walked',
    'hike-stage-highlight',
    'hike-stage-endpoints',
    'hike-live-position',
    'overnight-markers',
  ])
})
