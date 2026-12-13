import type { Map, StyleImageInterface } from 'maplibre-gl'

import { addRouteLayer } from './routeLayerOrder'

const LAYER = 'hike-live-position'
const LIVE = 'hike-position-live'
const STALE = 'hike-position-stale'
const PIXEL_RATIO = 2
const CENTER = 18
const size = CENTER * 2 * PIXEL_RATIO

function sprite() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context?.scale(PIXEL_RATIO, PIXEL_RATIO)
  const image: StyleImageInterface = {
    width: size,
    height: size,
    data: new Uint8Array(size * size * 4),
  }
  function disc(color: string, radius: number, opacity = 1) {
    if (!context) {
      return
    }
    context.beginPath()
    context.arc(CENTER, CENTER, radius, 0, 2 * Math.PI)
    context.fillStyle = color
    context.globalAlpha = opacity
    context.fill()
  }
  function draw(paint: () => void) {
    if (context) {
      context.clearRect(0, 0, CENTER * 2, CENTER * 2)
      paint()
      image.data = context.getImageData(0, 0, size, size).data
    }
  }

  return { image, disc, draw }
}

export function addPositionLayer(
  map: Map,
  source: string,
  tokens: Record<string, string>,
  indicator: () => HTMLElement | null,
  signal: AbortSignal,
) {
  const outdated = sprite()
  outdated.draw(() => {
    outdated.disc(tokens.paper, 8)
    outdated.disc(tokens.orange, 6)
  })
  const current = sprite()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const repaint = () => {
    map.triggerRepaint()
  }
  let lastFrame: string | undefined
  current.image.onAdd = () => {
    // Disposing the map can skip the individual sprite's removal callback.
    reducedMotion.addEventListener('change', repaint, { signal })
  }
  current.image.onRemove = () => {
    reducedMotion.removeEventListener('change', repaint)
  }
  current.image.render = () => {
    const dot = indicator()
    if (!dot) {
      return false
    }
    // Paint the shared CSS indicator into the sprite so the overnight layers can cover it.
    const { width, backgroundColor } = getComputedStyle(dot)
    const radius = Number.parseFloat(width) / 2
    const halo = getComputedStyle(dot, '::before')
    const scale = halo.transform === 'none' ? 0 : new DOMMatrixReadOnly(halo.transform).a
    const opacity = Number(halo.opacity)
    const color = halo.backgroundColor
    const frame = `${width}/${backgroundColor}/${color}/${String(scale)}/${String(opacity)}`
    if (halo.animationName !== 'none') {
      map.triggerRepaint()
    }
    if (frame === lastFrame) {
      return false
    }
    current.draw(() => {
      if (scale > 0) {
        current.disc(color, radius * scale, opacity)
      }
      current.disc(backgroundColor, radius)
    })
    lastFrame = frame

    return true
  }
  map.addImage(LIVE, current.image, { pixelRatio: PIXEL_RATIO })
  map.addImage(STALE, outdated.image, { pixelRatio: PIXEL_RATIO })
  addRouteLayer(map, {
    id: LAYER,
    source,
    type: 'symbol',
    filter: ['==', ['get', 'kind'], 'position'],
    layout: {
      'icon-image': LIVE,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-pitch-alignment': 'viewport',
      'icon-rotation-alignment': 'viewport',
    },
  })
}

export function setPositionStaleness(map: Map, outdated: boolean) {
  map.setLayoutProperty(LAYER, 'icon-image', outdated ? STALE : LIVE)
}
