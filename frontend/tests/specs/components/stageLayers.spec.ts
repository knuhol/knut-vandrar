import type { LayerSpecification, Map as RouteMap } from 'maplibre-gl'
import { route } from '../../support/hikeMap'
import type { RouteStage } from '@/api/tracking'
import { stageFeatures } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/stageFeatures'
import {
  attachStageLayers,
  stageAt,
} from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/stageLayers'

const stage: RouteStage = {
  track_id: 'trail',
  number: '1',
  first_line: 0,
  last_line: 0,
  status: 'pending',
  start: '',
  end: '',
  distance_metres: 2000,
  ascent_metres: 0,
  descent_metres: 0,
}

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')

afterEach(() => {
  if (originalMatchMedia) {
    Object.defineProperty(window, 'matchMedia', originalMatchMedia)
  } else {
    Reflect.deleteProperty(window, 'matchMedia')
  }
})

function attach() {
  const planned = { ...route, stages: [stage], tokens: { forest: 'green', paper: 'white' } }
  const canvas = document.createElement('canvas')
  canvas.style.setProperty('--color-orange-dark', 'orange')
  const media = { matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() }
  window.matchMedia = jest.fn().mockReturnValue(media)
  const layers = new Set(['endpoint', 'endpoint-loop-ring', 'overnight-markers'])
  const sources = new Set(['hike-route'])
  const setPaintProperty = jest.fn()
  const map = {
    getCanvas: () => canvas,
    getLayer: (id: string) => layers.has(id),
    getSource: (id: string) => sources.has(id),
    getPaintProperty: (id: string) => (id === 'endpoint' ? 7 : 12),
    addLayer: ({ id }: LayerSpecification) => layers.add(id),
    removeLayer: (id: string) => layers.delete(id),
    addSource: (id: string) => sources.add(id),
    removeSource: (id: string) => sources.delete(id),
    setPaintProperty,
    setFilter: jest.fn(),
  }
  const controls = attachStageLayers({
    instance: map as unknown as RouteMap,
    route: planned,
    pointSource: 'hike-route',
    stageData: stageFeatures(planned, planned.lines),
  })

  return { canvas, controls, layers, sources, media, setPaintProperty }
}

test('the first stage becomes active only after its start and honors reduced motion', () => {
  const { controls, setPaintProperty } = attach()
  expect(setPaintProperty).toHaveBeenCalledWith('hike-stage-hover', 'line-opacity-transition', {
    duration: 0,
  })
  for (const atStart of [true, false]) {
    controls.updatePaint(true, false, { line: 0, atStart, atEnd: false })
    expect(setPaintProperty).toHaveBeenCalledWith('hike-stage-highlight', 'line-color', [
      'case',
      ['in', ['get', 'stage'], ['literal', atStart ? ['trail'] : []]],
      'green',
      'orange',
    ])
  }
  controls.detach()
})

test('turning off stages restores the route paint and removes only stage resources', () => {
  const { canvas, controls, media, layers, sources, setPaintProperty } = attach()
  controls.select('trail')
  controls.setHovered('next')
  expect(canvas.style.cursor).toBe('pointer')
  expect(layers.has('hike-stage-endpoints')).toBe(true)
  controls.detach()
  expect(canvas.style.cursor).toBe('')
  expect(media.removeEventListener.mock.calls).toEqual(media.addEventListener.mock.calls)
  expect(layers).toEqual(new Set(['endpoint', 'endpoint-loop-ring', 'overnight-markers']))
  expect(sources).toEqual(new Set(['hike-route']))
  expect(setPaintProperty).toHaveBeenCalledWith('endpoint', 'circle-radius', 7)
  expect(setPaintProperty).toHaveBeenCalledWith('endpoint-loop-ring', 'circle-radius', 12)
})

test('an overnight marker takes priority over an overlapping stage hit', () => {
  const queryRenderedFeatures = jest.fn().mockReturnValue([{ properties: { key: 'stay' } }])
  const map = {
    getLayer: (id: string) => id === 'overnight-markers',
    queryRenderedFeatures,
  } as unknown as RouteMap

  expect(stageAt(map, [15, 20])).toBeUndefined()
  expect(queryRenderedFeatures).toHaveBeenCalledTimes(1)
  expect(queryRenderedFeatures).toHaveBeenCalledWith([15, 20], { layers: ['overnight-markers'] })
})
