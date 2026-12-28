import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { progress, route } from '../../support/hikeMap'
import {
  HikeOverviewMap,
  type MapHike,
} from '@/app/[locale]/hikes/components/HikeOverviewMap/HikeOverviewMap'
import { RouteMap } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/RouteMap'
import { messages } from '@/i18n/messages'

const mockLibrary = jest.fn<Promise<object>, []>()
const mockStage = jest.fn<void, [unknown]>()
const mockLabels = jest.fn<void, [unknown, unknown, AbortSignal, string?]>()
const mockMove = jest.fn<void, unknown[]>()
const mockCreateMap = jest.fn((_library: unknown, { container }: { container: HTMLElement }) =>
  mapDouble(container),
)

jest.mock('@/maps/publicMap', () => ({
  mapAttribution: () => 'Map credits',
  loadMapLibre: () => mockLibrary(),
  createPublicMap: (...args: Parameters<typeof mockCreateMap>) => mockCreateMap(...args),
  moveMapSurface: (...args: unknown[]) => {
    mockMove(...args)
  },
}))
jest.mock('@/maps/detailLabels', () => ({
  addOutdoorFacilities: () => jest.fn(),
  addDetailLabelLayer: (...args: Parameters<typeof mockLabels>) => {
    mockLabels(...args)
  },
}))
jest.mock('@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/positionSprite', () => ({
  addPositionLayer: jest.fn(),
  setPositionStaleness: jest.fn(),
}))
jest.mock('@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/useStageLayer', () => ({
  useStageLayer: ({ cursor }: { cursor: unknown }) => {
    mockStage(cursor)
  },
}))
jest.mock('@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/useOvernightLayer', () => ({
  useOvernightLayer: jest.fn(),
}))
jest.mock('@/navigation/motion', () => ({ motionDuration: () => 1000 }))

type Listener = (event: object) => void

function mapDouble(container: HTMLElement) {
  const events = new Map<string, Set<Listener>>()
  const setData = jest.fn<Promise<void>, [unknown]>().mockResolvedValue(undefined)

  return {
    on(event: string, callback: Listener) {
      const handlers = events.get(event) ?? new Set<Listener>()
      events.set(event, handlers)
      handlers.add(callback)

      return { unsubscribe: () => handlers.delete(callback) }
    },
    off: (event: string, callback: Listener) => events.get(event)?.delete(callback),
    emit(event: string, data = {}) {
      events.get(event)?.forEach((listener) => {
        listener(data)
      })
    },
    getContainer: () => container,
    getCanvas: () => container,
    getZoom: () => 9,
    getCenter: () => ({ lng: 15 }),
    project: () => ({ x: 0, y: 0 }),
    unproject: () => ({ toArray: () => [15, 60] }),
    triggerRepaint: jest.fn(),
    setFeatureState: jest.fn(),
    getBearing: () => 0,
    getLayer: () => undefined,
    isMoving: () => false,
    getSource: () => ({ setData }),
    isSourceLoaded: jest.fn(() => true),
    addLayer: jest.fn(),
    addSource: jest.fn(),
    fitBounds: jest.fn(),
    remove: jest.fn(),
    setData,
  }
}

let intersect: () => void

beforeEach(() => {
  jest.useFakeTimers()
  Object.assign(HTMLElement.prototype, { getAnimations: () => [] })
  mockLibrary.mockResolvedValue({})
  Object.assign(globalThis, {
    IntersectionObserver: class {
      constructor(callback: Listener) {
        intersect = () => {
          callback([{ isIntersecting: true }])
        }
      }
      observe = jest.fn()
      disconnect = jest.fn()
    },
    ResizeObserver: class {
      observe = jest.fn()
      disconnect = jest.fn()
    },
  })
})

afterEach(() => {
  jest.useRealTimers()
})

function scene(lon = 15, planned = route) {
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
      <RouteMap
        hikeId="example"
        route={planned}
        overnightStays={[]}
        timeZone="UTC"
        progress={progress(lon === 15 ? 0 : 2000, lon)}
      />
    </NextIntlClientProvider>
  )
}

async function startMap() {
  const view = render(scene())
  await act(() => {
    intersect()
    return Promise.resolve()
  })
  const map = mockCreateMap.mock.results[0].value as ReturnType<typeof mapDouble>
  act(() => {
    map.emit('style.load')
  })

  return { view, map }
}

test('layers precede the visible frame and replacing a route disposes its map and labels', async () => {
  const { view, map } = await startMap()
  expect(map.addSource).toHaveBeenCalled()
  expect(screen.getByRole('status')).toBeInTheDocument()
  act(() => {
    map.emit('sourcedata', { sourceId: 'openmaptiles', tile: {} })
    map.emit('render')
  })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()

  const signal: AbortSignal = mockLabels.mock.calls[0][2]
  view.rerender(scene(15, { ...route, revision: 'second' }))
  expect(signal.aborted).toBe(true)
  expect(map.remove).toHaveBeenCalledTimes(1)
  await act(() => {
    intersect()
    return Promise.resolve()
  })
  expect(mockCreateMap).toHaveBeenCalledTimes(2)
})

test('fullscreen transfers the same map between hosts', async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true
    },
    close(this: HTMLDialogElement) {
      this.open = false
      this.dispatchEvent(new Event('close'))
    },
  })
  const { map } = await startMap()
  act(() => {
    map.emit('sourcedata', { sourceId: 'openmaptiles', tile: {} })
    map.emit('render')
  })
  fireEvent.click(screen.getByRole('button', { name: 'Enlarge map' }))
  expect(mockMove).toHaveBeenLastCalledWith(map, expect.any(HTMLElement), true)
  fireEvent.click(screen.getByRole('button', { name: 'Close map' }))
  expect(mockMove).toHaveBeenLastCalledWith(map, expect.any(HTMLElement), false)
  expect(mockCreateMap).toHaveBeenCalledTimes(1)
})

test('a late import cannot create a map after its loading deadline', async () => {
  const library = Promise.withResolvers<object>()
  mockLibrary.mockReturnValueOnce(library.promise)
  render(scene())
  intersect()
  await act(() => jest.advanceTimersByTimeAsync(15_000))
  expect(screen.getByRole('link', { name: 'Download the route as GPX' })).toBeVisible()
  await act(() => {
    library.resolve({})
    return Promise.resolve()
  })
  expect(mockCreateMap).not.toHaveBeenCalled()
})

test.each(['resolve', 'reject'] as const)(
  'a pending frame cannot restart on %s after teardown',
  async (settle) => {
    const { view, map } = await startMap()
    const pending = Promise.withResolvers<void>()
    map.setData.mockReturnValueOnce(pending.promise)
    view.rerender(scene(15.04))
    await act(() => jest.advanceTimersByTimeAsync(180))
    expect(map.setData).toHaveBeenCalledTimes(2)
    view.unmount()
    pending[settle](undefined)
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(map.setData).toHaveBeenCalledTimes(2)
  },
)

test('a rejected frame recovers and the cursor waits for a source-ready render', async () => {
  const { view, map } = await startMap()
  map.setData.mockRejectedValueOnce(new Error('interrupted update'))
  view.rerender(scene(15.04))
  await act(() => jest.advanceTimersByTimeAsync(1100))
  expect(map.setData.mock.calls.length).toBeGreaterThan(2)
  map.isSourceLoaded.mockReturnValue(false)
  act(() => {
    map.emit('render')
  })
  expect(mockStage).toHaveBeenLastCalledWith(undefined)
  map.isSourceLoaded.mockReturnValue(true)
  act(() => {
    map.emit('render')
  })
  expect(mockStage).toHaveBeenLastCalledWith({ line: 0, atStart: false, atEnd: true })
})

test('keeps the browse panel inert while location geometry loads', () => {
  function overview(geometryPending: boolean) {
    return (
      <NextIntlClientProvider locale="en" messages={messages.en}>
        <HikeOverviewMap
          hikes={[]}
          introduction={null}
          browseTarget="locations"
          locations
          geometryPending={geometryPending}
        />
      </NextIntlClientProvider>
    )
  }
  const view = render(overview(true))
  const browseLink = screen.getByText('Browse all locations')
  expect(browseLink.closest('[inert]')).not.toBeNull()

  view.rerender(overview(false))
  expect(screen.getByRole('link', { name: 'Browse all locations' })).toBe(browseLink)
  expect(browseLink.closest('[inert]')).toBeNull()
})

test('a location data refresh retires the ready map before applying new feature state', async () => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready: Promise.resolve() },
  })
  globalThis.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: () => Promise.resolve({ style: {}, tokens: {} }) })
  const trail: MapHike = {
    id: 'trail',
    title: 'Trail',
    label: 'Trail',
    category: null,
    chooserOrder: 0,
    start: [15, 60],
    preview: null,
    feature: {
      bounds: [
        [15, 60],
        [16, 61],
      ],
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [15, 60],
            [16, 61],
          ],
        ],
      },
      area: 0,
      color: 'orange',
      surface: 'green',
    },
  }
  function location(excluded: string[]) {
    return (
      <NextIntlClientProvider locale="en" messages={messages.en}>
        <HikeOverviewMap
          hikes={[trail]}
          introduction={null}
          browseTarget="locations"
          locations
          detail
          excluded={new Set(excluded)}
        />
      </NextIntlClientProvider>
    )
  }
  function reveal(map: ReturnType<typeof mapDouble>) {
    act(() => {
      map.emit('sourcedata', { sourceId: 'openmaptiles', tile: {} })
      map.emit('render')
    })
  }
  const view = render(location([]))
  await act(() => Promise.resolve())
  const first = mockCreateMap.mock.results[0].value as ReturnType<typeof mapDouble>
  reveal(first)
  await act(() => Promise.resolve())
  const places = screen.getByRole('button', { name: 'Places' })
  expect(places).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(places)
  expect(places).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(places)
  expect(places).toHaveAttribute('aria-pressed', 'false')
  expect(first.setFeatureState).toHaveBeenCalledWith(
    { source: 'locations', id: 0 },
    { visible: true, excluded: false },
  )
  first.setFeatureState.mockClear()
  await act(() => {
    view.rerender(location(['trail']))
    return Promise.resolve()
  })
  expect(first.remove).toHaveBeenCalledTimes(1)
  expect(first.setFeatureState).not.toHaveBeenCalled()
  const second = mockCreateMap.mock.results[1].value as ReturnType<typeof mapDouble>
  expect(second.setFeatureState).not.toHaveBeenCalled()
  reveal(second)
  await act(() => Promise.resolve())
  expect(second.setFeatureState).toHaveBeenCalledWith(
    { source: 'locations', id: 0 },
    { visible: true, excluded: true },
  )
  view.unmount()
  expect(second.remove).toHaveBeenCalledTimes(1)
})
