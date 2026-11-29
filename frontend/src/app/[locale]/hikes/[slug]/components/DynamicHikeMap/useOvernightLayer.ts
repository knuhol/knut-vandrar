'use client'

import { useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { FeatureCollection, Point } from 'geojson'
import type { GeoJSONSource, Map, MapLayerMouseEvent, Popup } from 'maplibre-gl'

import { accommodationIconPaths } from '../accommodationIconPaths'
import { overnightLabels, overnightNightRanges } from './overnightLabels'
import styles from './RouteMap.module.css'
import type { OvernightStay } from '@/api/tracking'
import { accommodation } from '@/hiking/presentation'
import { outdoorPoiLabelSize } from '@/maps/detailLabels'

const source = 'overnight-stays'
const cluster = 'overnight-clusters'
const clusterCount = 'overnight-cluster-count'
const markers = 'overnight-markers'
const labels = 'overnight-labels'
const closeZoomStart = 15.5
const closeZoomEnd = 19
const labelOffsetPixels = 16
const closeLabelOffsetPixels = 33
const markerZoomEase: ['cubic-bezier', number, number, number, number] = [
  'cubic-bezier',
  0.25,
  0,
  0.4,
  1,
]

function addIcons(map: Map, forest: string, paper: string, white: string, trailColor: string) {
  const size = 32
  const pixelRatio = 4
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * pixelRatio
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return
  }
  context.scale(pixelRatio, pixelRatio)
  context.lineCap = context.lineJoin = 'round'
  context.lineWidth = 2
  for (const [kind, type] of Object.entries(accommodation)) {
    for (const provisional of [false, true]) {
      context.clearRect(0, 0, size, size)
      context.beginPath()
      context.arc(16, 16, provisional ? 11.5 : 14, 0, 2 * Math.PI)
      context.fillStyle = provisional ? white : forest
      context.fill()
      context.beginPath()
      context.arc(16, 16, 14, 0, 2 * Math.PI)
      context.strokeStyle = provisional ? trailColor : paper
      context.setLineDash(provisional ? [3, 3] : [])
      context.stroke()
      context.setLineDash([])
      context.save()
      context.translate(16, 16)
      const glyphScale = provisional ? 0.82 : 1
      context.scale(glyphScale, glyphScale)
      context.translate(-12, -12)
      context.strokeStyle = provisional ? trailColor : paper
      context.stroke(new Path2D(accommodationIconPaths[type]))
      context.restore()
      map.addImage(
        `${source}-${kind}-${String(provisional)}`,
        context.getImageData(0, 0, canvas.width, canvas.height),
        { pixelRatio },
      )
    }
  }
}

function featureData(stays: OvernightStay[], texts: string[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: stays.map((stay, index) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [stay.longitude, stay.latitude] },
      properties: {
        key: stay.id ?? stay.arrival_at,
        label: texts[index],
        provisional: Boolean(stay.provisional_date),
        icon: `${source}-${stay.accommodation_type}-${String(Boolean(stay.provisional_date))}`,
      },
    })),
  }
}

export function useOvernightLayer({
  map,
  stays,
  tokens,
  trailColor,
  enabled,
  timeZone,
  startsAt,
  effectiveTime,
}: {
  map?: Map
  stays: OvernightStay[]
  tokens: Record<string, string>
  trailColor: string
  enabled: boolean
  timeZone: string
  startsAt?: string
  effectiveTime?: number
}) {
  const t = useTranslations('Site.map')
  const kindLabel = useTranslations('Site.accommodation')
  const locale = useLocale()
  const nightRanges = useMemo(
    () => overnightNightRanges(stays, startsAt, timeZone),
    [stays, startsAt, timeZone],
  )
  const lastSnapshot = useRef<{ source: GeoJSONSource; contents: string } | undefined>(undefined)

  const renderDetails = useEffectEvent((key: string, target: HTMLDivElement) => {
    const index = stays.findIndex((item) => (item.id ?? item.arrival_at) === key)
    if (!enabled || index === -1) {
      return false
    }
    const stay = stays[index]
    const kind = kindLabel(accommodation[stay.accommodation_type])
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
    const timestamp = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    })
    const heading = document.createElement('strong')
    heading.className = styles.overnightPopupHeading
    const summary = document.createElement('p')
    summary.className = styles.overnightPopupSummary
    const [first, last] = nightRanges[index] ?? []
    const night =
      first === undefined || last === undefined
        ? undefined
        : first === last
          ? t('overnightNight', { number: first })
          : t('overnightNightRange', { first, last })
    heading.textContent = [night, stay.name || kind].filter(Boolean).join(' · ')
    summary.textContent = stay.name ? kind : ''

    const timing = document.createElement('div')
    timing.className = styles.overnightPopupTiming
    function addTimestamp(label: string, value: string) {
      const row = document.createElement('p')
      row.className = styles.overnightPopupTimestamp
      const time = document.createElement('time')
      time.dateTime = value
      time.textContent = timestamp.format(new Date(value))
      row.append(`${label} `, time)
      timing.append(row)
    }

    if (stay.arrival_at) {
      addTimestamp(t('overnightArrival'), stay.arrival_at)
    } else if (stay.overnight_dates.length > 0) {
      const range = document.createElement('p')
      range.textContent = date.formatRange(
        new Date(stay.overnight_dates[0]),
        new Date(stay.overnight_dates[stay.overnight_dates.length - 1]),
      )
      timing.append(range)
    }
    if (stay.departure_at) {
      addTimestamp(t('overnightDeparture'), stay.departure_at)
    }

    const status = document.createElement('div')
    status.className = styles.overnightPopupStatus
    if (stay.provisional_date && stay.stationary_since) {
      const minutes = Math.max(
        0,
        Math.floor(((effectiveTime ?? Date.now()) - Date.parse(stay.stationary_since)) / 60_000),
      )
      const unit = new Intl.NumberFormat(locale, {
        style: 'unit',
        unit: minutes >= 60 ? 'hour' : 'minute',
      })
      const duration = minutes >= 60 ? unit.format(Math.floor(minutes / 60)) : unit.format(minutes)
      const presumed = document.createElement('p')
      presumed.className = styles.overnightPopupPresumed
      presumed.textContent = stay.arrival_at
        ? t('presumedOvernight')
        : `${t('presumedOvernight')} · ${date.format(new Date(stay.provisional_date))}`
      const stationary = document.createElement('p')
      stationary.textContent = t('stationaryTime', { duration })
      status.append(presumed, stationary)
    }
    target.replaceChildren(heading, summary, timing, status)
    return true
  })

  const popupCloseLabel = useEffectEvent(() => t('closeOvernight'))
  const getColors = useEffectEvent(() => ({
    forest: tokens.forest,
    paper: tokens.paper,
    trail: trailColor,
  }))

  useEffect(() => {
    if (!map) {
      return
    }
    const instance = map
    const element = instance.getContainer()
    const { forest, paper, trail } = getColors()
    const white = getComputedStyle(element).getPropertyValue('--color-white').trim()
    addIcons(map, forest, paper, white, trail)
    map.addSource(source, {
      type: 'geojson',
      data: featureData([], []),
      cluster: true,
      clusterRadius: 36,
    })
    map.addLayer({
      id: cluster,
      source,
      type: 'circle',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': forest,
        'circle-radius': 16,
        'circle-stroke-color': paper,
        'circle-stroke-width': 2,
      },
    })
    map.addLayer({
      id: clusterCount,
      source,
      type: 'symbol',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': paper },
    })
    map.addLayer({
      id: markers,
      source,
      type: 'symbol',
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': [
          'interpolate',
          markerZoomEase,
          ['zoom'],
          closeZoomStart,
          1,
          closeZoomEnd,
          1.9,
        ],
      },
    })
    map.addLayer({
      id: labels,
      source,
      type: 'symbol',
      filter: ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'label'], '']],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Bold'],
        'text-size': outdoorPoiLabelSize,
        // The label already includes its intended break. Leave room for the full name below it.
        'text-max-width': 24,
        'text-anchor': 'top',
        'text-offset': [0, labelOffsetPixels / outdoorPoiLabelSize],
      },
      paint: {
        'text-color': ['case', ['==', ['get', 'provisional'], true], trail, forest],
        'text-halo-color': paper,
        'text-halo-width': 1.5,
        // Paint translation follows fractional zoom, while layout offsets update at integer zoom.
        'text-translate': [
          'interpolate',
          markerZoomEase,
          ['zoom'],
          closeZoomStart,
          ['literal', [0, 0]],
          closeZoomEnd,
          ['literal', [0, closeLabelOffsetPixels - labelOffsetPixels]],
        ],
        'text-translate-anchor': 'viewport',
      },
    })

    let popup: Popup | undefined
    let active = true
    let markerRequest = 0
    async function openMarker(event: MapLayerMouseEvent) {
      const point = event.features?.[0]
      const key: unknown = point?.properties.key
      if (typeof key !== 'string' || point?.geometry.type !== 'Point') {
        return
      }
      const [longitude, latitude] = point.geometry.coordinates
      const request = ++markerRequest
      const { Popup } = await import(/* webpackChunkName: 'hike-map' */ 'maplibre-gl')
      if (!active || request !== markerRequest) {
        return
      }
      const content = document.createElement('div')
      if (!renderDetails(key, content)) {
        return
      }
      popup?.remove()
      popup = new Popup({
        className: styles.overnightPopup,
        focusAfterOpen: false,
        // Let the stylesheet size the popup against the map viewport.
        maxWidth: '',
      })
        .setLngLat([longitude, latitude])
        .setDOMContent(content)
        .addTo(instance)
      const refresh = () => {
        if (!renderDetails(key, content)) {
          popup?.remove()
        }
      }
      element.addEventListener('overnights:updated', refresh)
      const close = content.parentElement?.querySelector('.maplibregl-popup-close-button')
      close?.setAttribute('aria-label', popupCloseLabel())
      close?.classList.add('focus-inset')
      close?.setAttribute('data-keyboard-focus-only', '')
      popup.once('close', () => {
        element.removeEventListener('overnights:updated', refresh)
      })
    }

    function onMarker(event: MapLayerMouseEvent) {
      void openMarker(event).catch(() => undefined)
    }

    function onCluster(event: MapLayerMouseEvent) {
      const point = event.features?.[0]
      if (point?.geometry.type !== 'Point') {
        return
      }
      const [longitude, latitude] = point.geometry.coordinates
      void map
        ?.getSource<GeoJSONSource>(source)
        ?.getClusterExpansionZoom(Number(point.properties.cluster_id))
        .then((zoom) => active && instance.easeTo({ center: [longitude, latitude], zoom }))
        .catch(() => undefined)
    }
    const canvas = map.getCanvas()
    const enter = () => {
      canvas.style.cursor = 'pointer'
    }
    const leave = () => {
      canvas.style.cursor = ''
    }
    map.on('click', markers, onMarker)
    map.on('click', labels, onMarker)
    map.on('click', cluster, onCluster)
    for (const layer of [markers, labels, cluster]) {
      map.on('mouseenter', layer, enter)
      map.on('mouseleave', layer, leave)
    }
    return () => {
      active = false
      popup?.remove()
      map.off('click', markers, onMarker)
      map.off('click', labels, onMarker)
      map.off('click', cluster, onCluster)
      for (const layer of [markers, labels, cluster]) {
        map.off('mouseenter', layer, enter)
        map.off('mouseleave', layer, leave)
      }
    }
  }, [map])

  useEffect(() => {
    const mapSource = map?.getSource<GeoJSONSource>(source)
    if (!mapSource) {
      return
    }
    const visible = enabled ? stays : []
    const texts = overnightLabels(visible, nightRanges, (first, last) =>
      first === last ? t('nightNumber', { number: first }) : t('nightRange', { first, last }),
    )
    const data = featureData(visible, texts)
    const contents = JSON.stringify(data)
    const previous = lastSnapshot.current
    if (previous?.source === mapSource && previous.contents === contents) {
      return
    }
    lastSnapshot.current = { source: mapSource, contents }
    void mapSource.setData(data)
  }, [enabled, map, nightRanges, stays, t])

  useEffect(() => {
    map?.getContainer().dispatchEvent(new Event('overnights:updated'))
  }, [effectiveTime, enabled, map, nightRanges, stays, t])
}
