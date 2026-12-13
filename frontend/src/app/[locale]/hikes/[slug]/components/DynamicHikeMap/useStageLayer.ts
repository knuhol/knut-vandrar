'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import type {
  ExpressionSpecification,
  FilterSpecification,
  Map as MapInstance,
  MapMouseEvent,
  Popup,
} from 'maplibre-gl'

import { detailGroup, detailIcon, detailRow, detailText } from './mapDetailContent'
import { stageCursor, type StageCursor } from './positionMotion'
import type { stageFeatures } from './stageFeatures'
import { overnightInteractiveLayers } from './useOvernightLayer'
import { addRouteLayer } from './routeLayerOrder'
import styles from './RouteMap.module.scss'

import type { PlannedMap, RouteStage, StageStatuses } from '@/api/tracking'
import { openMapDetails } from '@/maps/mapDetailsPopup'
import { motionDuration } from '@/navigation/motion'

const SOURCE = 'hike-stages'
const HIT = 'hike-stage-hit'
const HOVER = 'hike-stage-hover'
const HIGHLIGHT = 'hike-stage-highlight'
const BOUNDARIES = 'hike-stage-boundaries'
const ENDPOINTS = 'hike-stage-endpoints'
const layers = [HIT, HOVER, HIGHLIGHT, BOUNDARIES, ENDPOINTS]

type Coordinate = [number, number]
type UpdateStagePaint = (
  tracking: boolean,
  completed: boolean,
  cursor: StageCursor | undefined,
  statuses?: StageStatuses,
) => void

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

export function useStageLayer({
  map,
  route,
  stageData,
  pointSource,
  enabled,
  statuses,
  timeZone,
  tracking,
  completed,
  cursor,
  restoreFocus,
}: {
  map?: MapInstance
  route: PlannedMap
  stageData: ReturnType<typeof stageFeatures>
  pointSource: string
  enabled: boolean
  statuses?: StageStatuses
  timeZone: string
  tracking: boolean
  completed: boolean
  cursor?: StageCursor
  restoreFocus: () => void
}) {
  const t = useTranslations('Site.map')
  const format = useFormatter()
  const updatePaint = useRef<UpdateStagePaint>(undefined)
  const open = useRef<{ stage: RouteStage; content: HTMLDivElement }>(undefined)

  const showDetails = useEffectEvent((stage: RouteStage, content: HTMLDivElement) => {
    const status = statuses?.[stage.track_id] ?? stage
    let name = stage.label
    if (!name) {
      name = stage.number ? t('stageNumber', { number: stage.number }) : t('unnumberedStage')
    }

    const heading = detailText('h2', name, styles.mapDetailsHeading)
    const locations = detailText('div', undefined, styles.stageLocations)
    locations.append(
      detailGroup(
        detailText('p', t('details.start'), styles.detailLabel),
        detailText('p', stage.start || t('stageUnknown')),
      ),
      detailGroup(
        detailText('p', t('details.finish'), styles.detailLabel),
        detailText('p', stage.end || t('stageUnknown')),
      ),
    )

    const kilometers = format.number(stage.distance_metres / 1000, {
      style: 'unit',
      unit: 'kilometer',
      maximumFractionDigits: 0,
    })
    const height = (value?: number | null) =>
      value == null
        ? t('stageUnknown')
        : format.number(Math.round(value), { style: 'unit', unit: 'meter' })
    const metrics = detailText('div', undefined, styles.stageMetrics)
    for (const [icon, label, value] of [
      ['route', t('details.distance'), kilometers],
      ['ascent', t('details.ascent'), height(stage.ascent_metres)],
      ['descent', t('details.descent'), height(stage.descent_metres)],
    ] as const) {
      const metric = detailText('div')
      metric.append(
        detailIcon(icon),
        detailText('p', value, styles.detailValue),
        detailText('p', label, styles.detailLabel),
      )
      metrics.append(metric)
    }

    const state = detailRow(status.status, detailText('strong', t(`stageState.${status.status}`)))
    state.dataset.detailStatus = status.status

    const completion = status.completion_at ?? status.completion_date
    if (completion) {
      const timestamp = new Date(completion)
      const zone = status.completion_at ? timeZone : 'UTC'
      let label = format.dateTime(timestamp, { dateStyle: 'medium', timeZone: zone })

      if (status.completion_at) {
        const time = format.dateTime(timestamp, { timeStyle: 'short', timeZone: zone })
        label += ` · ${time}`
      }

      const date = detailText('time', label, styles.detailLabel)
      date.dateTime = completion
      state.lastElementChild?.append(date)
    }
    content.replaceChildren(heading, locations, detailGroup(metrics), detailGroup(state))
  })

  const closeLabel = useEffectEvent(() => t('closeStage'))
  const returnFocus = useEffectEvent(restoreFocus)
  useEffect(() => {
    if (!map || !enabled || !route.stages?.length || !map.getSource(pointSource)) {
      return
    }
    const instance = map
    const stages = route.stages
    const canvas = instance.getCanvas()
    const style = getComputedStyle(canvas)
    const color = style.getPropertyValue('--color-orange-dark').trim()
    const outline = route.tokens[route.overlay.outlineColorToken]
    const enlargement = route.overlay.markerStrokeWidth / 2
    const selectedRadius = route.overlay.markerRadius + enlargement
    const loopRing = 'endpoint-loop-ring'
    const ringRadius: unknown = instance.getLayer(loopRing)
      ? instance.getPaintProperty(loopRing, 'circle-radius')
      : undefined
    const { data, boundaryIds, trailEndpoints } = stageData
    const trailRadius = instance.getPaintProperty(
      'endpoint',
      'circle-radius',
    ) as ExpressionSpecification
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
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
    instance.addSource(SOURCE, { type: 'geojson', data })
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

    const green = route.tokens[route.overlay.startColorToken]
    updatePaint.current = (tracking, completed, cursor, statuses) => {
      let position = cursor
      if (!tracking) {
        position = route.stop ? stageCursor(route.lines, route.stop) : undefined
      }

      const incomplete: string[] = []
      const recordedCompletedStages: string[] = []

      for (const stage of stages) {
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
          [
            'any',
            ['==', ['get', 'passed'], true],
            ['in', ['get', property], ['literal', recorded]],
          ],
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

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    function setTransition() {
      const duration = motionDuration(canvas, '--duration-control-color')
      instance.setPaintProperty(HOVER, 'line-opacity-transition', { duration })
    }
    setTransition()
    reducedMotion.addEventListener('change', setTransition)

    let current: Popup | undefined
    let request = 0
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
        instance.setPaintProperty(loopRing, 'circle-radius', ringRadius + extraRadius)
      }

      instance.setFilter(BOUNDARIES, [
        'all',
        ['has', 'boundary'],
        ['!', ['in', ['get', 'boundary'], ['literal', boundaryIds.get(id) ?? []]]],
      ])
    }
    function stageAt(point: Coordinate) {
      const overnightLayers = overnightInteractiveLayers.filter((layer) => instance.getLayer(layer))
      if (
        overnightLayers.length > 0 &&
        instance.queryRenderedFeatures(point, { layers: overnightLayers }).length > 0
      ) {
        return
      }

      return nearestStage(instance, point)
    }
    async function onClick(event: MapMouseEvent) {
      const id = stageAt([event.point.x, event.point.y])
      const stage = stages.find((entry) => entry.track_id === id)
      if (!stage) {
        return
      }
      const pending = ++request
      const { Popup } = await import(/* webpackChunkName: 'hike-map' */ 'maplibre-gl')
      if (pending !== request) {
        return
      }
      current?.remove()
      const content = document.createElement('div')
      showDetails(stage, content)
      const { popup, close } = openMapDetails(
        Popup,
        instance,
        event.lngLat,
        content,
        closeLabel(),
        { keepOpen: true },
      )
      current = popup
      select(stage.track_id)
      open.current = { stage, content }
      close?.focus({ preventScroll: true })
      popup.on('close', () => {
        const focused = document.activeElement === close || document.activeElement === document.body
        open.current = undefined
        current = undefined
        select('')
        if (focused) {
          returnFocus()
        }
      })
    }

    const click = (event: MapMouseEvent) => {
      void onClick(event).catch(() => undefined)
    }
    const canHover = window.matchMedia('(any-hover: hover)')
    function move(event: PointerEvent) {
      if (!canHover.matches || event.pointerType !== 'mouse' || event.buttons !== 0) {
        return
      }
      const bounds = canvas.getBoundingClientRect()
      setHovered(stageAt([event.clientX - bounds.left, event.clientY - bounds.top]))
    }
    const leave = () => {
      setHovered()
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && current) {
        event.preventDefault()
        event.stopPropagation()
        current.remove()
      }
    }
    instance.getContainer().addEventListener('keydown', keydown)
    instance.on('click', click)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('pointerdown', leave)

    return () => {
      updatePaint.current = undefined
      request++
      current?.remove()
      if (selected) {
        select('')
      }
      instance.off('click', click)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('pointerdown', leave)
      reducedMotion.removeEventListener('change', setTransition)
      instance.getContainer().removeEventListener('keydown', keydown)
      leave()
      for (const layer of layers) {
        if (instance.getLayer(layer)) {
          instance.removeLayer(layer)
        }
      }
      if (instance.getSource(SOURCE)) {
        instance.removeSource(SOURCE)
      }
    }
  }, [enabled, map, pointSource, route, stageData])

  useEffect(() => {
    updatePaint.current?.(tracking, completed, cursor, statuses)
  }, [completed, cursor, enabled, map, pointSource, route, stageData, statuses, tracking])

  useEffect(() => {
    if (open.current) {
      showDetails(open.current.stage, open.current.content)
    }
  }, [format, statuses, t, timeZone])
}
