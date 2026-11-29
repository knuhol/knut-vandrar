import type { Map, StyleImageInterface } from 'maplibre-gl'

import { motionDuration } from '@/navigation/motion'

const positionLayer = 'hike-live-position'
const liveImage = 'hike-position-live'
const staleImage = 'hike-position-stale'
const radius = 8
const border = 2
const pixelRatio = 2
const center = 24
const size = center * 2 * pixelRatio

function positionImage(
  map: Map,
  fill: string,
  outline: string,
  live: boolean,
): StyleImageInterface {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: live })
  const image: StyleImageInterface = {
    width: size,
    height: size,
    data: new Uint8Array(size * size * 4),
  }
  if (!context) {
    return image
  }

  context.scale(pixelRatio, pixelRatio)
  function disc(color: string, discRadius: number, opacity = 1) {
    if (!context) {
      return
    }
    context.beginPath()
    context.arc(center, center, discRadius, 0, 2 * Math.PI)
    context.fillStyle = color
    context.globalAlpha = opacity
    context.fill()
  }

  function draw(pulse?: number) {
    if (!context) {
      return
    }
    context.clearRect(0, 0, center * 2, center * 2)
    if (pulse !== undefined) {
      disc(fill, radius * (1 + 1.6 * pulse), 0.65 * (1 - pulse))
    }
    disc(outline, radius)
    disc(fill, radius - border)
    image.data = context.getImageData(0, 0, size, size).data
  }

  draw()
  if (live) {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const container = map.getContainer()
    let duration = motionDuration(container, '--duration-live-pulse')
    let lastPulse = false

    const updateMotion = () => {
      duration = motionDuration(container, '--duration-live-pulse')
      map.triggerRepaint()
    }

    image.onAdd = () => {
      preference.addEventListener('change', updateMotion)
    }
    image.onRemove = () => {
      preference.removeEventListener('change', updateMotion)
    }
    image.render = () => {
      if (duration) {
        const progress = (performance.now() % duration) / duration
        draw(1 - (1 - progress) ** 3)
        lastPulse = true
        map.triggerRepaint()
        return true
      }
      if (lastPulse) {
        draw()
        lastPulse = false
        return true
      }
      return false
    }
  }
  return image
}

export function addPositionLayer(
  map: Map,
  source: string,
  tokens: Record<string, string>,
  stale: boolean,
) {
  map.addImage(liveImage, positionImage(map, tokens.error, tokens.paper, true), { pixelRatio })
  map.addImage(staleImage, positionImage(map, tokens.orange, tokens.paper, false), { pixelRatio })
  map.addLayer({
    id: positionLayer,
    source,
    type: 'symbol',
    filter: ['==', ['get', 'kind'], 'position'],
    layout: {
      'icon-image': stale ? staleImage : liveImage,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-pitch-alignment': 'viewport',
      'icon-rotation-alignment': 'viewport',
    },
  })
}

export function setPositionStaleness(map: Map, stale: boolean) {
  map.setLayoutProperty(positionLayer, 'icon-image', stale ? staleImage : liveImage)
}
