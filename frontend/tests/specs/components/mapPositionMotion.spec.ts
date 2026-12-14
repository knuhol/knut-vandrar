import { route } from '../../support/hikeMap'
import type { RouteStage } from '@/api/tracking'
import {
  positionMotion,
  stageCursor,
} from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/positionMotion'
import { displayPoint } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/routeFeatures'
import {
  stageFeatures,
  stagePointsForCursor,
  type StagePoint,
} from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/stageFeatures'

const trail = [
  [
    [0, 0],
    [1, 0],
    [1, 1],
  ],
]
const start = { line: 0, edge: 0, coordinates: [0.5, 0] }
const finish = { line: 0, edge: 1, coordinates: [1, 0.5] }

test('moves along both sides of a bend and can resume from an intermediate position', () => {
  const sample = positionMotion(trail, start, finish)
  expect(sample?.(0.25).coordinates).toEqual([0.75, 0])
  const current = sample?.(0.75)
  expect(current).toEqual({ line: 0, edge: 1, coordinates: [1, 0.25] })
  if (!current) {
    throw new Error('Expected an intermediate position')
  }
  expect(positionMotion(trail, current, finish)?.(0.5).coordinates).toEqual([1, 0.375])
  expect(sample?.(1)).toEqual(finish)
})

test('follows the trail backwards in replay', () => {
  const sample = positionMotion(trail, finish, start)
  expect(sample?.(0.25).coordinates).toEqual([1, 0.25])
  expect(sample?.(0.75).coordinates).toEqual([0.75, 0])
  expect(sample?.(1)).toEqual(start)
})

test('does not animate a stationary point', () => {
  expect(positionMotion(trail, start, start)).toBeUndefined()
})

test('only reaches the stage boundary when the animated marker reaches the end', () => {
  const boundary = { line: 0, edge: 1, coordinates: [1, 1] }
  const sample = positionMotion(trail, finish, boundary)
  if (!sample) {
    throw new Error('Expected movement towards the boundary')
  }
  const points: StagePoint[] = [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: boundary.coordinates },
      properties: { boundary: 'shared', line: boundary.line, end: true },
    },
  ]
  expect(stagePointsForCursor(points, stageCursor(trail, sample(0.99)))[0].properties.passed).toBe(
    false,
  )
  expect(stagePointsForCursor(points, stageCursor(trail, sample(1)))[0].properties.passed).toBe(
    true,
  )
})

test('skips repeated points and spends no animation time between separate tracks', () => {
  const lines = [
    [
      [0, 0],
      [0, 0],
      [1, 0],
    ],
    [
      [20, 0],
      [21, 0],
    ],
  ]
  const origin = { line: 0, edge: 0, coordinates: [0, 0] }
  const destination = { line: 1, edge: 0, coordinates: [21, 0] }
  const move = positionMotion(lines, origin, destination)

  expect(move?.(0.5)).toEqual({ line: 0, edge: 1, coordinates: [1, 0] })
  expect(move?.(0.75).coordinates).toEqual([20.5, 0])
  expect(move?.(1)).toBe(destination)
  expect(positionMotion(lines, destination, origin)?.(0.75).coordinates).toEqual([0.5, 0])
})

test('crosses the dateline by the short arc and recognizes a wrapped endpoint', () => {
  const lines = [
    [
      [179, 0],
      [-179, 0],
    ],
  ]
  const origin = { line: 0, edge: 0, coordinates: [179, 0] }
  const destination = { line: 0, edge: 0, coordinates: [-179, 0] }
  expect(positionMotion(lines, origin, destination)?.(0.5).coordinates).toEqual([180, 0])
  expect(stageCursor(lines, { ...destination, coordinates: [181, 0] }).atEnd).toBe(true)
})

test('keeps both exact world edges and wraps points beyond them', () => {
  const centered = {
    ...route,
    bounds: [
      [-5, 0],
      [5, 0],
    ],
  }

  expect(displayPoint([-180, 1], centered)).toEqual([-180, 1])
  expect(displayPoint([180, 1], centered)).toEqual([180, 1])
  expect(displayPoint([-541, 1], centered)).toEqual([179, 1])
  expect(displayPoint([541, 1], centered)).toEqual([-179, 1])
})

test('consecutive stages share a boundary across the dateline only within 15 metres', () => {
  const stages = [0, 1].map((line): RouteStage => ({
    track_id: String(line),
    number: String(line + 1),
    first_line: line,
    last_line: line,
    status: 'pending',
    start: '',
    end: '',
    distance_metres: 1000,
    ascent_metres: 0,
    descent_metres: 0,
  }))
  const crossing = { ...route, stages, start: [179, 0], finish: [-179, 0] }

  function boundaries(nextLongitude: number) {
    const lines = [
      [crossing.start, [179.99995, 0]],
      [[nextLongitude, 0], crossing.finish],
    ]
    const { points } = stageFeatures(crossing, lines)

    return points.filter((point) => point.properties.boundary)
  }

  expect(boundaries(-179.99995)).toHaveLength(1)
  expect(boundaries(-179.9999)).toHaveLength(2)
})
