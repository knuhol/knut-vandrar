import type { Map } from 'maplibre-gl'

import { BASEMAP_SOURCE, initialMapLoad } from '@/maps/initialMapLoad'

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  jest.useRealTimers()
})

test('reveals a settled composition after the visible map sources and markers are ready', () => {
  let render: () => void = jest.fn()
  let tile: (event: { sourceId: string; tile?: object }) => void = jest.fn()
  const unsubscribe = jest.fn()
  const loaded = new Set([BASEMAP_SOURCE])
  const moving = jest.fn().mockReturnValue(true)
  const map = {
    on(name: 'render' | 'sourcedata', listener: typeof render | typeof tile) {
      if (name === 'render') {
        render = listener as typeof render
      } else {
        tile = listener
      }
      return { unsubscribe }
    },
    isMoving: moving,
    getZoom: () => 6,
    getLayer: (id: string) =>
      id === 'vandrar-hillshade'
        ? { source: 'relief', isHidden: () => false }
        : { source: 'contours', isHidden: () => true },
    getSource: () => ({}),
    isSourceLoaded: (id: string) => loaded.has(id),
  } as unknown as Map
  const ready = jest.fn()
  const failed = jest.fn()
  const load = initialMapLoad(ready, failed)
  const markerImagesReady = jest.fn().mockReturnValue(false)
  load.watch(map, ['route'], markerImagesReady)

  render()
  tile({ sourceId: 'terrain', tile: {} })
  loaded.add('route')
  moving.mockReturnValue(false)
  render()
  expect(ready).not.toHaveBeenCalled()

  tile({ sourceId: BASEMAP_SOURCE, tile: {} })
  loaded.delete('route')
  render()
  expect(ready).not.toHaveBeenCalled()

  loaded.add('route')
  moving.mockReturnValue(true)
  render()
  expect(ready).not.toHaveBeenCalled()

  moving.mockReturnValue(false)
  render()
  expect(ready).not.toHaveBeenCalled()

  loaded.add('relief')
  render()
  expect(markerImagesReady).toHaveBeenCalled()
  expect(ready).not.toHaveBeenCalled()

  markerImagesReady.mockReturnValue(true)
  render()
  expect(ready).toHaveBeenCalledTimes(1)
  expect(unsubscribe).toHaveBeenCalledTimes(2)
  jest.runOnlyPendingTimers()
  expect(failed).not.toHaveBeenCalled()
})

test('times out a stalled request and clears an unmounted request', () => {
  const ready = jest.fn()
  const failed = jest.fn()
  const stalled = initialMapLoad(ready, failed)

  jest.runOnlyPendingTimers()
  expect(stalled.signal.aborted).toBe(true)
  expect(failed).toHaveBeenCalledTimes(1)
  expect(ready).not.toHaveBeenCalled()

  const unmounted = initialMapLoad(ready, failed)
  unmounted.dispose()
  jest.runOnlyPendingTimers()
  expect(unmounted.signal.aborted).toBe(true)
  expect(failed).toHaveBeenCalledTimes(1)
})
