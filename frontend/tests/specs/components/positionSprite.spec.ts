import type { Map, StyleImageInterface } from 'maplibre-gl'

import { addPositionLayer } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/positionSprite'

test('motion changes stop repainting a disposed map even without image removal', () => {
  const media = new EventTarget()
  window.matchMedia = jest.fn().mockReturnValue(media)
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const repaint = jest.fn()
  const map = {
    addImage(id: string, image: StyleImageInterface) {
      image.onAdd?.(map, id)
    },
    getLayer: jest.fn(),
    addLayer: jest.fn(),
    triggerRepaint: repaint,
  } as unknown as Map
  const lifetime = new AbortController()

  addPositionLayer(map, 'route', {}, () => null, lifetime.signal)
  media.dispatchEvent(new Event('change'))
  expect(repaint).toHaveBeenCalledTimes(1)

  lifetime.abort()
  media.dispatchEvent(new Event('change'))
  expect(repaint).toHaveBeenCalledTimes(1)
})
