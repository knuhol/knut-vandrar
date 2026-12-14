import type { ExpressionSpecification, FilterSpecification, Map as MapInstance } from 'maplibre-gl'
import { stageCursor, type StageCursor } from './positionMotion'
import { addRouteLayer, overnightInteractiveLayers } from './routeLayerOrder'
import type { stageFeatures } from './stageFeatures'
import type { PlannedMap, StageStatuses } from '@/api/tracking'
import { motionDuration } from '@/navigation/motion'

const LOOP_RING = 'endpoint-loop-ring'
const SOURCE = 'hike-stages'
const HIT = 'hike-stage-hit'
const HOVER = 'hike-stage-hover'
const HIGHLIGHT = 'hike-stage-highlight'
const BOUNDARIES = 'hike-stage-boundaries'
const ENDPOINTS = 'hike-stage-endpoints'
const layers = [HIT, HOVER, HIGHLIGHT, BOUNDARIES, ENDPOINTS]

type Coordinate = [number, number]
export type UpdateStagePaint = (
  tracking: boolean,
  completed: boolean,
  cursor: StageCursor | undefined,
  statuses?: StageStatuses,
) => void

type StageData = ReturnType<typeof stageFeatures>

const stageLine = (id: string): FilterSpecification => [
  'all',
  ['==', ['geometry-type'], 'LineString'],
  ['==', ['get', 'stage'], id],
]
const stageEndpoints = (id: string): FilterSpecification => [
  'all',
  ['==', ['geometry-type'], 'Point'],
  ['==', ['get', 'stage'], id],
]

function nearestStage(map: MapInstance, point: Coordinate) {
  const [clickX, clickY] = point
  const hits = map.queryRenderedFeatures(point, { layers: [HIT] })
  let nearest: string | undefined
  let bestDistanceSquared = Number.POSITIVE_INFINITY

  for (const { properties, geometry } of hits) {
    const id: unknown = properties.stage
    if (typeof id !== 'string') {
      continue
    }

    if (geometry.type !== 'MultiLineString' && geometry.type !== 'LineString') {
      continue
    }

    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
    for (const line of lines) {
      const [firstLongitude, firstLatitude] = line[0]
      let previous = map.project([firstLongitude, firstLatitude])

      for (const [longitude, latitude] of line.slice(1)) {
        const projected = map.project([longitude, latitude])
        const edge = projected.sub(previous)
        const offsetX = clickX - previous.x
        const offsetY = clickY - previous.y

        // Clamp the projection to the segment. Repeated vertices use the first point.
        const lengthSquared = edge.x ** 2 + edge.y ** 2
        let fraction = 0
        if (lengthSquared) {
          const projection = edge.x * offsetX + edge.y * offsetY
          fraction = Math.min(1, Math.max(0, projection / lengthSquared))
        }

        const gapX = offsetX - fraction * edge.x
        const gapY = offsetY - fraction * edge.y
        const distanceSquared = gapX ** 2 + gapY ** 2

        if (distanceSquared < bestDistanceSquared) {
          bestDistanceSquared = distanceSquared
          nearest = id
        }

        previous = projected
      }
    }
  }

  return nearest
}

export function stageAt(instance: MapInstance, point: Coordinate) {
  const overnightLayers = overnightInteractiveLayers.filter((layer) => instance.getLayer(layer))
  if (
    overnightLayers.length > 0 &&
    instance.queryRenderedFeatures(point, { layers: overnightLayers }).length > 0
  ) {
    return
  }

  return nearestStage(instance, point)
}

interface StageSurface {
  instance: MapInstance
  route: PlannedMap
  stageData: StageData
  pointSource: string
}

function addStageLayers(
  { instance, route, stageData, pointSource }: StageSurface,
  color: string,
  selectedRadius: number,
) {
  const outline = route.tokens[route.overlay.outlineColorToken]
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  instance.addSource(SOURCE, { type: 'geojson', data: stageData.data })
  addRouteLayer(instance, {
    id: HIT,
    source: SOURCE,
    type: 'line',
    filter: ['==', ['geometry-type'], 'LineString'],
    layout,
    paint: { 'line-width': 36, 'line-opacity': 0 },
  })
  addRouteLayer(instance, {
    id: HOVER,
    source: SOURCE,
    type: 'line',
    layout,
    filter: stageLine(''),
    paint: {
      'line-width': route.overlay.outlineWidth,
      'line-color': color,
      'line-opacity': 0,
    },
  })
  addRouteLayer(instance, {
    id: HIGHLIGHT,
    source: SOURCE,
    type: 'line',
    layout,
    filter: stageLine(''),
    paint: {
      'line-width': route.overlay.outlineWidth,
      'line-color': color,
    },
  })
  addRouteLayer(instance, {
    id: BOUNDARIES,
    source: pointSource,
    type: 'circle',
    filter: ['has', 'boundary'],
    paint: {
      'circle-radius': route.overlay.markerRadius * 0.65,
      'circle-color': color,
      'circle-stroke-color': outline,
      'circle-stroke-width': route.overlay.markerStrokeWidth / 2,
    },
  })
  addRouteLayer(instance, {
    id: ENDPOINTS,
    source: pointSource,
    type: 'circle',
    filter: stageEndpoints(''),
    paint: {
      'circle-radius': selectedRadius,
      'circle-color': color,
      'circle-stroke-color': outline,
      'circle-stroke-width': route.overlay.markerStrokeWidth,
    },
  })
}

// Line progress follows the live cursor. The boundary dots retain completed stages from the recording.
function stageProgress(
  route: PlannedMap,
  tracking: boolean,
  completed: boolean,
  cursor?: StageCursor,
  statuses?: StageStatuses,
) {
  let position = cursor
  if (!tracking) {
    position = route.stop ? stageCursor(route.lines, route.stop) : undefined
  }

  const incomplete: string[] = []
  const recordedCompletedStages: string[] = []

  for (const stage of route.stages ?? []) {
    if (!tracking && stage.status === 'completed') {
      recordedCompletedStages.push(stage.track_id)
    }

    const status = statuses?.[stage.track_id] ?? stage
    if (completed || status.status === 'completed') {
      continue
    }

    const atStart = position && stage.first_line === position.line && position.atStart
    if (!position || stage.first_line > position.line || atStart) {
      incomplete.push(stage.track_id)
    }
  }

  return { incomplete, recordedCompletedStages }
}

function stagePainter(
  { instance, route, stageData }: StageSurface,
  color: string,
): UpdateStagePaint {
  const { boundaryIds } = stageData
  const green = route.tokens[route.overlay.startColorToken]

  return (tracking, completed, cursor, statuses) => {
    const { incomplete, recordedCompletedStages } = stageProgress(
      route,
      tracking,
      completed,
      cursor,
      statuses,
    )
    const unfinished: ExpressionSpecification = ['in', ['get', 'stage'], ['literal', incomplete]]
    const lineColor: ExpressionSpecification = ['case', unfinished, green, color]
    instance.setPaintProperty(HOVER, 'line-color', lineColor)
    instance.setPaintProperty(HIGHLIGHT, 'line-color', lineColor)

    const recordedBoundaries = recordedCompletedStages.flatMap((id) => boundaryIds.get(id) ?? [])
    function pointColor(
      property: 'stage' | 'boundary',
      recorded: string[],
    ): ExpressionSpecification | string {
      if (completed) {
        return color
      }

      return [
        'case',
        ['any', ['==', ['get', 'passed'], true], ['in', ['get', property], ['literal', recorded]]],
        color,
        green,
      ]
    }
    instance.setPaintProperty(
      BOUNDARIES,
      'circle-color',
      pointColor('boundary', recordedBoundaries),
    )
    instance.setPaintProperty(
      ENDPOINTS,
      'circle-color',
      pointColor('stage', recordedCompletedStages),
    )
  }
}

// Stage markers temporarily resize the route endpoints. Restore their original paint before detaching.
export function attachStageLayers(surface: StageSurface) {
  const { instance, route, stageData } = surface
  const canvas = instance.getCanvas()
  const style = getComputedStyle(canvas)
  const color = style.getPropertyValue('--color-orange-dark').trim()
  const enlargement = route.overlay.markerStrokeWidth / 2
  const selectedRadius = route.overlay.markerRadius + enlargement
  const ringRadius: unknown = instance.getLayer(LOOP_RING)
    ? instance.getPaintProperty(LOOP_RING, 'circle-radius')
    : undefined
  const { boundaryIds, trailEndpoints } = stageData
  const trailRadius = instance.getPaintProperty(
    'endpoint',
    'circle-radius',
  ) as ExpressionSpecification

  addStageLayers(surface, color, selectedRadius)
  const updatePaint = stagePainter(surface, color)
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  function setTransition() {
    const duration = motionDuration(canvas, '--duration-control-color')
    instance.setPaintProperty(HOVER, 'line-opacity-transition', { duration })
  }
  setTransition()
  reducedMotion.addEventListener('change', setTransition)

  let selected = ''
  let hovered: string | undefined
  function setHovered(id?: string) {
    if (hovered === id) {
      return
    }
    hovered = id
    canvas.style.cursor = id ? 'pointer' : ''
    if (id && id !== selected) {
      instance.setFilter(HOVER, stageLine(id))
    }
    instance.setPaintProperty(HOVER, 'line-opacity', id && id !== selected ? 1 : 0)
  }
  function select(id: string) {
    selected = id
    setHovered()
    instance.setFilter(HIGHLIGHT, stageLine(id))
    instance.setFilter(ENDPOINTS, stageEndpoints(id))

    const trailEnds = trailEndpoints.get(id)
    let radius = trailRadius
    if (trailEnds) {
      radius = [
        'case',
        ['in', ['get', 'kind'], ['literal', [...trailEnds]]],
        selectedRadius,
        trailRadius,
      ]
    }

    instance.setPaintProperty('endpoint', 'circle-radius', radius)

    if (typeof ringRadius === 'number') {
      const extraRadius = trailEnds?.has('loop') ? enlargement : 0
      instance.setPaintProperty(LOOP_RING, 'circle-radius', ringRadius + extraRadius)
    }

    instance.setFilter(BOUNDARIES, [
      'all',
      ['has', 'boundary'],
      ['!', ['in', ['get', 'boundary'], ['literal', boundaryIds.get(id) ?? []]]],
    ])
  }

  function detach() {
    if (selected) {
      select('')
    }
    reducedMotion.removeEventListener('change', setTransition)
    setHovered()
    for (const layer of layers) {
      if (instance.getLayer(layer)) {
        instance.removeLayer(layer)
      }
    }
    if (instance.getSource(SOURCE)) {
      instance.removeSource(SOURCE)
    }
  }

  return { updatePaint, select, setHovered, detach }
}
