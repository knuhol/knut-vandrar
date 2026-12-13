import type { FeatureCollection, Point } from 'geojson'
import type { Map } from 'maplibre-gl'

import {
  addRouteLayer,
  OVERNIGHT_CLUSTER,
  OVERNIGHT_CLUSTER_COUNT,
  OVERNIGHT_MARKERS,
  OVERNIGHT_LABELS,
} from './routeLayerOrder'
import type { OvernightStay } from '@/api/tracking'
import { accommodationType } from '@/hiking/presentation'
import { accommodationIcons } from '@/icons/accommodation'
import { drawOutlineIcon } from '@/maps/drawOutlineIcon'
import { OUTDOOR_POI_LABEL_SIZE } from '@/maps/detailLabels'

export const OVERNIGHT_SOURCE = 'overnight-stays'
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
        `${OVERNIGHT_SOURCE}-${type}-${String(provisional)}`,
        context.getImageData(0, 0, canvas.width, canvas.height),
        { pixelRatio },
      )
    }
  }
}

export function overnightFeatures(
  stays: OvernightStay[],
  texts: string[],
): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: stays.map((stay, index) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [stay.longitude, stay.latitude] },
      properties: {
        key: stay.id ?? stay.arrival_at,
        label: texts[index],
        provisional: Boolean(stay.provisional_date),
        icon: `${OVERNIGHT_SOURCE}-${accommodationType(stay.accommodation_type)}-${String(Boolean(stay.provisional_date))}`,
      },
    })),
  }
}

interface OvernightColors {
  forest: string
  paper: string
  trail: string
}

// The route surface owns this source, its sprites and layers for the lifetime of the map.
export function installOvernightLayers(map: Map, colors: OvernightColors) {
  const { forest, paper, trail } = colors
  const white = getComputedStyle(map.getContainer()).getPropertyValue('--color-white').trim()
  addIcons(map, forest, paper, white, trail)
  map.addSource(OVERNIGHT_SOURCE, {
    type: 'geojson',
    data: overnightFeatures([], []),
    cluster: true,
    clusterRadius: 36,
  })
  addRouteLayer(map, {
    id: OVERNIGHT_CLUSTER,
    source: OVERNIGHT_SOURCE,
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
    id: OVERNIGHT_CLUSTER_COUNT,
    source: OVERNIGHT_SOURCE,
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
    id: OVERNIGHT_MARKERS,
    source: OVERNIGHT_SOURCE,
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
    id: OVERNIGHT_LABELS,
    source: OVERNIGHT_SOURCE,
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
}
