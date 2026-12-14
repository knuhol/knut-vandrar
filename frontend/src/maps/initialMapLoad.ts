import type { Map } from 'maplibre-gl'

// Bound a stalled network or worker without imposing a minimum loading time.
const INITIAL_MAP_DEADLINE = 15_000
export const BASEMAP_SOURCE = 'openmaptiles'
const reliefLayers = ['vandrar-hillshade', 'vandrar-contour-lines']

export function initialMapLoad(onReady: () => void, onUnavailable: () => void) {
  const controller = new AbortController()
  let stopWatching: (() => void) | undefined
  let settled = false
  const timer = window.setTimeout(unavailable, INITIAL_MAP_DEADLINE)

  function detach() {
    stopWatching?.()
    stopWatching = undefined
  }

  function dispose() {
    window.clearTimeout(timer)
    controller.abort()
    detach()
  }

  function unavailable() {
    if (!settled && !controller.signal.aborted) {
      settled = true
      dispose()
      onUnavailable()
    }
  }

  function watch(map: Map, overlaySources: string[] = [], compositionReady = () => true) {
    if (settled || controller.signal.aborted) {
      return
    }
    const sources = [BASEMAP_SOURCE, ...overlaySources]
    let visibleTile = false
    const tiles = map.on('sourcedata', (event) => {
      if (event.sourceId === BASEMAP_SOURCE && event.tile) {
        visibleTile = true
      }
    })
    const frames = map.on('render', () => {
      if (map.isMoving() || !visibleTile) {
        return
      }
      const zoom = map.getZoom()
      const relief = reliefLayers.flatMap((id) => {
        const layer = map.getLayer(id)
        return layer?.source && !layer.isHidden(zoom) ? [layer.source] : []
      })
      if (
        ![...sources, ...relief].every(
          (source) => map.getSource(source) && map.isSourceLoaded(source),
        ) ||
        !compositionReady()
      ) {
        return
      }

      settled = true
      window.clearTimeout(timer)
      detach()
      onReady()
    })
    stopWatching = () => {
      tiles.unsubscribe()
      frames.unsubscribe()
    }
  }

  return { signal: controller.signal, watch, unavailable, dispose }
}
