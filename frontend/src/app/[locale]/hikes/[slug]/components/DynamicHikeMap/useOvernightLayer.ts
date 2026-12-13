'use client'

import { useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { FeatureCollection, Point } from 'geojson'
import type { GeoJSONSource, Map, MapLayerMouseEvent, Popup } from 'maplibre-gl'

import { detailGroup, detailOutlineIcon, detailRow, detailText } from './mapDetailContent'
import { addRouteLayer } from './routeLayerOrder'
import { overnightDateLabel, overnightLabel, overnightNightRanges } from './overnightLabels'
import styles from './RouteMap.module.scss'

import type { OvernightStay } from '@/api/tracking'
import { accommodationType } from '@/hiking/presentation'
import { accommodationIcons } from '@/icons/accommodation'
import { drawOutlineIcon } from '@/maps/drawOutlineIcon'
import { OUTDOOR_POI_LABEL_SIZE } from '@/maps/detailLabels'
import { openMapDetails } from '@/maps/mapDetailsPopup'

const SOURCE = 'overnight-stays'
const CLUSTER = 'overnight-clusters'
const CLUSTER_COUNT = 'overnight-cluster-count'
const MARKERS = 'overnight-markers'
const LABELS = 'overnight-labels'
export const overnightInteractiveLayers = [MARKERS, LABELS, CLUSTER]
const CLOSE_ZOOM_START = 15.5
const CLOSE_ZOOM_END = 19
const LABEL_OFFSET_PIXELS = 16
const CLOSE_LABEL_OFFSET_PIXELS = 33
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
  for (const [type, { shapes }] of Object.entries(accommodationIcons)) {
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
      // Leave space between the widest glyphs and the marker ring.
      const glyphSize = provisional ? 20 : 22
      drawOutlineIcon(context, shapes, size / 2, glyphSize, provisional ? trailColor : paper)
      map.addImage(
        `${SOURCE}-${type}-${String(provisional)}`,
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
        icon: `${SOURCE}-${accommodationType(stay.accommodation_type)}-${String(Boolean(stay.provisional_date))}`,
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
  const nightLabels = useMemo(() => {
    const rangeLabel = (first: number, last: number) =>
      first === last ? t('nightNumber', { number: first }) : t('nightRange', { first, last })
    const listLabel = (numbers: string) => t('nightList', { numbers })

    return nightRanges.map((ranges) => overnightLabel(ranges, locale, rangeLabel, listLabel))
  }, [locale, nightRanges, t])

  const lastSnapshot = useRef<{ source: GeoJSONSource; contents: string } | undefined>(undefined)

  const renderDetails = useEffectEvent((key: string, target: HTMLDivElement) => {
    const index = stays.findIndex((item) => (item.id ?? item.arrival_at) === key)
    if (!enabled || index === -1) {
      return false
    }

    const stay = stays[index]
    const type = accommodationType(stay.accommodation_type)
    const kind = kindLabel(type)
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
    const localDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone })
    const localTime = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone })
    const night = nightLabels[index]

    const heading = detailText('h2', undefined, styles.mapDetailsHeading)
    heading.append(detailOutlineIcon(accommodationIcons[type].shapes), night || kind)
    const place = detailText('div', undefined, styles.overnightPlace)
    if (stay.name || night) {
      place.append(detailText('p', stay.name || kind, styles.detailValue))
    }
    if (stay.name && night) {
      place.append(detailText('p', kind, styles.detailLabel))
    }

    const timing = detailGroup()
    function addTimestamp(icon: 'arrival' | 'departure', label: string, value: string) {
      const instant = new Date(value)
      const time = detailText('time', `${localDate.format(instant)} · ${localTime.format(instant)}`)
      time.dateTime = value
      timing.append(detailRow(icon, detailText('p', label, styles.detailLabel), time))
    }

    if (stay.arrival_at) {
      addTimestamp('arrival', t('overnightArrival'), stay.arrival_at)
    } else if (stay.overnight_dates.length > 0) {
      timing.append(detailText('p', overnightDateLabel(stay.overnight_dates, locale)))
    }
    if (stay.departure_at) {
      addTimestamp('departure', t('overnightDeparture'), stay.departure_at)
    }

    function readableDuration(minutes: number) {
      const hours = Math.floor(minutes / 60)
      const remainder = minutes % 60
      const unit = (value: number, name: 'hour' | 'minute') =>
        new Intl.NumberFormat(locale, { style: 'unit', unit: name }).format(value)

      const parts = []
      if (hours > 0) {
        parts.push(unit(hours, 'hour'))
      }
      if (remainder || !hours) {
        parts.push(unit(remainder, 'minute'))
      }

      return parts.join(' ')
    }

    const footer = detailGroup()
    if (stay.provisional_date && stay.stationary_since) {
      const now = effectiveTime ?? Date.now()
      const stationaryMs = now - Date.parse(stay.stationary_since)
      const minutes = Math.max(0, Math.floor(stationaryMs / 60_000))

      let presumed = t('presumedOvernight')
      if (!stay.arrival_at) {
        const nightDate = date.format(new Date(stay.provisional_date))
        presumed += ` · ${nightDate}`
      }

      const row = detailRow(
        'presumed',
        detailText('strong', presumed),
        detailText(
          'p',
          t('stationaryTime', { duration: readableDuration(minutes) }),
          styles.detailLabel,
        ),
      )
      row.dataset.detailStatus = 'presumed'
      footer.append(row)
    } else if (stay.arrival_at && stay.departure_at) {
      const arrival = Date.parse(stay.arrival_at)
      const departure = Date.parse(stay.departure_at)
      const minutes = Math.floor((departure - arrival) / 60_000)

      if (minutes >= 0) {
        const duration = detailText('div', undefined, styles.overnightDuration)
        duration.append(
          detailText('span', t('details.overnightDuration')),
          detailText('strong', readableDuration(minutes)),
        )
        footer.append(detailRow('duration', duration))
      }
    }

    target.replaceChildren(heading, place, timing, footer)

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
    map.addSource(SOURCE, {
      type: 'geojson',
      data: featureData([], []),
      cluster: true,
      clusterRadius: 36,
    })
    addRouteLayer(map, {
      id: CLUSTER,
      source: SOURCE,
      type: 'circle',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': forest,
        'circle-radius': 16,
        'circle-stroke-color': paper,
        'circle-stroke-width': 2,
      },
    })
    addRouteLayer(map, {
      id: CLUSTER_COUNT,
      source: SOURCE,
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
    addRouteLayer(map, {
      id: MARKERS,
      source: SOURCE,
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
          CLOSE_ZOOM_START,
          1,
          CLOSE_ZOOM_END,
          1.9,
        ],
      },
    })
    addRouteLayer(map, {
      id: LABELS,
      source: SOURCE,
      type: 'symbol',
      filter: ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'label'], '']],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Bold'],
        'text-size': OUTDOOR_POI_LABEL_SIZE,
        'text-anchor': 'top',
        'text-offset': [0, LABEL_OFFSET_PIXELS / OUTDOOR_POI_LABEL_SIZE],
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
          CLOSE_ZOOM_START,
          ['literal', [0, 0]],
          CLOSE_ZOOM_END,
          ['literal', [0, CLOSE_LABEL_OFFSET_PIXELS - LABEL_OFFSET_PIXELS]],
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
      popup = openMapDetails(
        Popup,
        instance,
        [longitude, latitude],
        content,
        popupCloseLabel(),
      ).popup
      const refresh = () => {
        if (!renderDetails(key, content)) {
          popup?.remove()
        }
      }
      element.addEventListener('overnights:updated', refresh)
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
        ?.getSource<GeoJSONSource>(SOURCE)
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
    map.on('click', MARKERS, onMarker)
    map.on('click', LABELS, onMarker)
    map.on('click', CLUSTER, onCluster)
    for (const layer of overnightInteractiveLayers) {
      map.on('mouseenter', layer, enter)
      map.on('mouseleave', layer, leave)
    }

    return () => {
      active = false
      popup?.remove()
      map.off('click', MARKERS, onMarker)
      map.off('click', LABELS, onMarker)
      map.off('click', CLUSTER, onCluster)
      for (const layer of overnightInteractiveLayers) {
        map.off('mouseenter', layer, enter)
        map.off('mouseleave', layer, leave)
      }
    }
  }, [map])

  useEffect(() => {
    const mapSource = map?.getSource<GeoJSONSource>(SOURCE)
    if (!mapSource) {
      return
    }
    const visible = enabled ? stays : []
    const data = featureData(visible, nightLabels)
    const contents = JSON.stringify(data)
    const previous = lastSnapshot.current
    if (previous?.source === mapSource && previous.contents === contents) {
      return
    }
    lastSnapshot.current = { source: mapSource, contents }
    void mapSource.setData(data)
  }, [enabled, map, nightLabels, stays])

  useEffect(() => {
    map?.getContainer().dispatchEvent(new Event('overnights:updated'))
  }, [effectiveTime, enabled, map, nightLabels, stays, t])
}
