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

import { stageCursor, type StageCursor } from './positionMotion'
import type { stageFeatures } from './stageFeatures'
import { detailGroup, detailIcon, detailRow, detailText } from './mapDetailContent'
import { openMapDetails } from './mapDetailsPopup'
import { overnightInteractiveLayers } from './useOvernightLayer'
import styles from './RouteMap.module.css'
import type { PlannedMap, RouteStage, StageStatuses } from '@/api/tracking'
import { motionDuration } from '@/navigation/motion'

const source = 'hike-stages'
const hit = 'hike-stage-hit'
const hover = 'hike-stage-hover'
const highlight = 'hike-stage-highlight'
const boundaries = 'hike-stage-boundaries'
const endpoints = 'hike-stage-endpoints'
const layers = [hit, hover, highlight, boundaries, endpoints]

type Coordinate = [number, number]

function nearestStage(map: MapInstance, point: Coordinate) {
  let nearest: string | undefined
  let best = Number.POSITIVE_INFINITY
  for (const { properties, geometry } of map.queryRenderedFeatures(point, {
    layers: [hit],
  })) {
    const id: unknown = properties.stage
    if (typeof id !== 'string') {
      continue
    }
    const lines =
      geometry.type === 'MultiLineString'
        ? geometry.coordinates
        : geometry.type === 'LineString'
          ? [geometry.coordinates]
          : []
    for (const line of lines) {
      let previous = map.project([line[0][0], line[0][1]])
      for (const [lon, lat] of line.slice(1)) {
        const projected = map.project([lon, lat])
        const edge = projected.sub(previous)
        const clickX = point[0] - previous.x
        const clickY = point[1] - previous.y
        const lengthSquared = edge.x ** 2 + edge.y ** 2
        const t = lengthSquared
          ? Math.min(1, Math.max(0, (edge.x * clickX + edge.y * clickY) / lengthSquared))
          : 0
        const distanceSquared = (clickX - t * edge.x) ** 2 + (clickY - t * edge.y) ** 2
        if (distanceSquared < best) {
          best = distanceSquared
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
  const updatePaint =
    useRef<
      (
        tracking: boolean,
        completed: boolean,
        cursor: StageCursor | undefined,
        statuses?: StageStatuses,
      ) => void
    >(undefined)
  const open = useRef<{ stage: RouteStage; content: HTMLDivElement }>(undefined)

  const showDetails = useEffectEvent((stage: RouteStage, content: HTMLDivElement) => {
    const status = statuses?.[stage.track_id] ?? stage
    const name =
      stage.label ||
      (stage.number ? t('stageNumber', { number: stage.number }) : t('unnumberedStage'))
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
    const completed = status.completion_at ?? status.completion_date
    if (completed) {
      const timestamp = new Date(completed)
      const zone = status.completion_at ? timeZone : 'UTC'
      const day = format.dateTime(timestamp, { dateStyle: 'medium', timeZone: zone })
      const label = status.completion_at
        ? `${day} · ${format.dateTime(timestamp, { timeStyle: 'short', timeZone: zone })}`
        : day
      const date = detailText('time', label, styles.detailLabel)
      date.dateTime = completed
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
    const above = instance.getLayer('hike-live-position') ? 'hike-live-position' : undefined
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
    instance.addSource(source, { type: 'geojson', data })
    instance.addLayer(
      {
        id: hit,
        source,
        type: 'line',
        filter: ['==', ['geometry-type'], 'LineString'],
        layout,
        paint: { 'line-width': 36, 'line-opacity': 0 },
      },
      above,
    )
    instance.addLayer(
      {
        id: hover,
        source,
        type: 'line',
        layout,
        filter: stageLine(''),
        paint: {
          'line-width': route.overlay.outlineWidth,
          'line-color': color,
          'line-opacity': 0,
        },
      },
      above,
    )
    instance.addLayer(
      {
        id: highlight,
        source,
        type: 'line',
        layout,
        filter: stageLine(''),
        paint: {
          'line-width': route.overlay.outlineWidth,
          'line-color': color,
        },
      },
      above,
    )
    instance.addLayer(
      {
        id: boundaries,
        source: pointSource,
        type: 'circle',
        filter: ['has', 'boundary'],
        paint: {
          'circle-radius': route.overlay.markerRadius * 0.65,
          'circle-color': color,
          'circle-stroke-color': outline,
          'circle-stroke-width': route.overlay.markerStrokeWidth / 2,
        },
      },
      above,
    )
    instance.addLayer(
      {
        id: endpoints,
        source: pointSource,
        type: 'circle',
        filter: stageEndpoints(''),
        paint: {
          'circle-radius': selectedRadius,
          'circle-color': color,
          'circle-stroke-color': outline,
          'circle-stroke-width': route.overlay.markerStrokeWidth,
        },
      },
      above,
    )

    const green = route.tokens[route.overlay.startColorToken]
    updatePaint.current = (tracking, completed, cursor, statuses) => {
      const position = tracking
        ? cursor
        : route.stop
          ? stageCursor(route.lines, route.stop)
          : undefined
      const incomplete = completed
        ? []
        : stages.filter(
            (stage) =>
              (statuses?.[stage.track_id] ?? stage).status !== 'completed' &&
              (!position ||
                stage.first_line > position.line ||
                (stage.first_line === position.line && position.atStart)),
          )
      const unfinished: ExpressionSpecification = [
        'in',
        ['get', 'stage'],
        ['literal', incomplete.map((stage) => stage.track_id)],
      ]
      const lineColor: ExpressionSpecification = ['case', unfinished, green, color]
      instance.setPaintProperty(hover, 'line-color', lineColor)
      instance.setPaintProperty(highlight, 'line-color', lineColor)
      const recordedCompletedStages = tracking
        ? []
        : stages.filter((stage) => stage.status === 'completed').map((stage) => stage.track_id)
      const recordedBoundaries = recordedCompletedStages.flatMap((id) => boundaryIds.get(id) ?? [])
      function pointColor(
        property: 'stage' | 'boundary',
        recorded: string[],
      ): ExpressionSpecification | string {
        return completed
          ? color
          : [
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
        boundaries,
        'circle-color',
        pointColor('boundary', recordedBoundaries),
      )
      instance.setPaintProperty(
        endpoints,
        'circle-color',
        pointColor('stage', recordedCompletedStages),
      )
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    function setTransition() {
      const duration = motionDuration(canvas, '--duration-control-color')
      instance.setPaintProperty(hover, 'line-opacity-transition', { duration })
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
        instance.setFilter(hover, stageLine(id))
      }
      instance.setPaintProperty(hover, 'line-opacity', id && id !== selected ? 1 : 0)
    }
    function select(id: string) {
      selected = id
      setHovered()
      instance.setFilter(highlight, stageLine(id))
      instance.setFilter(endpoints, stageEndpoints(id))
      const trailEnds = trailEndpoints.get(id)
      instance.setPaintProperty(
        'endpoint',
        'circle-radius',
        trailEnds
          ? [
              'case',
              ['in', ['get', 'kind'], ['literal', [...trailEnds]]],
              selectedRadius,
              trailRadius,
            ]
          : trailRadius,
      )

      if (typeof ringRadius === 'number') {
        instance.setPaintProperty(
          loopRing,
          'circle-radius',
          ringRadius + (trailEnds?.has('loop') ? enlargement : 0),
        )
      }
      instance.setFilter(boundaries, [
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
        true,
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
      if (instance.getSource(source)) {
        instance.removeSource(source)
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
