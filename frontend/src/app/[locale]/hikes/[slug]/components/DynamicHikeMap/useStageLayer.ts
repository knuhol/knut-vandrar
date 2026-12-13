'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import type { Map as MapInstance, MapMouseEvent, Popup } from 'maplibre-gl'

import { detailGroup, detailIcon, detailRow, detailText } from './mapDetailContent'
import type { StageCursor } from './positionMotion'
import type { stageFeatures } from './stageFeatures'
import { attachStageLayers, stageAt, type UpdateStagePaint } from './stageLayers'
import styles from './RouteMap.module.scss'

import type { PlannedMap, RouteStage, StageStatuses } from '@/api/tracking'
import { openMapDetails } from '@/maps/mapDetailsPopup'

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
    const layers = attachStageLayers({ instance, route, stageData, pointSource })
    updatePaint.current = layers.updatePaint

    let current: Popup | undefined
    let request = 0

    async function onClick(event: MapMouseEvent) {
      const id = stageAt(instance, [event.point.x, event.point.y])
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
      layers.select(stage.track_id)
      open.current = { stage, content }
      close?.focus({ preventScroll: true })
      popup.on('close', () => {
        const focused = document.activeElement === close || document.activeElement === document.body
        open.current = undefined
        current = undefined
        layers.select('')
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
      layers.setHovered(
        stageAt(instance, [event.clientX - bounds.left, event.clientY - bounds.top]),
      )
    }
    const leave = () => {
      layers.setHovered()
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
      instance.off('click', click)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('pointerdown', leave)
      instance.getContainer().removeEventListener('keydown', keydown)
      layers.detach()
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
