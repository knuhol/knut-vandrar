'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Map as MapInstance, StyleSpecification } from 'maplibre-gl'

import { fitCollection, projectStart, type Start } from './camera'
import { markerClusters, type Cluster } from './clusters'
import {
  transitionMarkers,
  type MarkerGroup,
  type MarkerMotion,
  type VisibleMarker,
} from './markerTransitions'
import styles from './HikeOverviewMap.module.scss'
import type { MapHike } from './HikeOverviewMap'

import { publicConfig } from '@/config/public'
import { createPublicMap, loadMapLibre, moveMapSurface } from '@/maps/publicMap'
import { initialMapLoad } from '@/maps/initialMapLoad'
import { motionDuration } from '@/navigation/motion'

type RunningMap = { map: MapInstance }

export type MapCluster = MarkerGroup<MapHike>

function markerSize(element: HTMLElement) {
  const css = getComputedStyle(element)
  return {
    width: Number.parseFloat(css.getPropertyValue('--marker-width')),
    height: Number.parseFloat(css.getPropertyValue('--marker-height')),
    cluster: Number.parseFloat(css.getPropertyValue('--cluster-size')),
    gap: Number.parseFloat(css.getPropertyValue('--marker-gap')),
  }
}

export function useOverviewMap(hikes: MapHike[], fullscreen: boolean) {
  const t = useTranslations('Site.map')
  const labels = useTranslations('Site.hikeCollection')
  const host = useRef<HTMLDivElement>(null)
  const fullHost = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const markerLayer = useRef<HTMLDivElement>(null)
  const fitViewport = useRef<HTMLDivElement>(null)
  const initialMarkers = useRef<VisibleMarker<MapHike>[] | undefined>(undefined)
  const paintedMarkers = useRef<VisibleMarker<MapHike>[] | undefined>(undefined)

  const [running, setRunning] = useState<RunningMap>()
  const [clusters, setClusters] = useState<VisibleMarker<MapHike>[]>([])
  const [failed, setFailed] = useState(false)
  const [loadedMap, setLoadedMap] = useState<MapInstance>()
  const [zoomed, setZoomed] = useState(false)
  const initialHost = useRef<HTMLDivElement | null>(null)
  const completedMotions = useRef(new Map<string, MarkerMotion>())
  const completionFrame = useRef(0)

  useEffect(() => {
    const inline = host.current
    if (!inline || hikes.length === 0) {
      return
    }

    initialHost.current = inline
    let map: MapInstance | undefined
    let layoutObserver: ResizeObserver | undefined
    let fitFrame = 0
    function releaseMap() {
      layoutObserver?.disconnect()
      cancelAnimationFrame(fitFrame)
      map?.remove()
      map?.getContainer().remove()
      map = undefined
    }

    const loading = initialMapLoad(
      () => {
        layoutObserver?.disconnect()
        setLoadedMap(map)
      },
      () => {
        releaseMap()
        setFailed(true)
      },
    )

    async function initialize(target: HTMLDivElement) {
      const [maplibre, response] = await Promise.all([
        loadMapLibre(),
        fetch(publicConfig.collectionMapUrl, { signal: loading.signal }),
        document.fonts.ready,
      ])
      if (!response.ok) {
        throw new Error('Could not load the hike map style')
      }
      const { style, tokens } = (await response.json()) as {
        style: StyleSpecification
        tokens: Record<string, string>
      }
      if (loading.signal.aborted) {
        return
      }
      const points: Start[] = hikes.map(({ start }) => start)
      const container = document.createElement('div')
      container.className = styles.canvas
      target.append(container)
      const instance = createPublicMap(
        maplibre,
        {
          container,
          cooperativeGestures: true,
          center: points[0],
          locale: {
            'Map.Title': labels('overviewMap'),
            'AttributionControl.ToggleAttribution': t('attribution'),
            'CooperativeGesturesHandler.WindowsHelpText': t('scrollZoom', { key: 'Ctrl' }),
            'CooperativeGesturesHandler.MacHelpText': t('scrollZoom', { key: '⌘' }),
            'CooperativeGesturesHandler.MobileHelpText': t('twoFingerPan'),
          },
        },
        style,
        tokens,
        t('terrainSources'),
        loading.unavailable,
      )
      map = instance
      const attribution = container.querySelector('.maplibregl-ctrl-attrib')
      const viewport = fitViewport.current
      if (!viewport) {
        loading.unavailable()
        return
      }

      let revealed = false
      let fittedLayout = ''
      initialMarkers.current = undefined
      paintedMarkers.current = undefined

      function clusterMarkers() {
        const view = container.getBoundingClientRect()
        const size = markerSize(container)
        const gutter = Math.max(size.width, size.height)
        const markers = hikes.flatMap((item) => {
          const { x, y } = projectStart(instance, item.start)
          return x >= -gutter &&
            x <= view.width + gutter &&
            y >= -gutter &&
            y <= view.height + gutter
            ? [{ x, y, item }]
            : []
        })
        const next = markerClusters(markers, size).map((cluster) => mapCluster(instance, cluster))
        const animate = revealed && motionDuration(container, '--duration-map-overlay') > 0
        if (!revealed) {
          initialMarkers.current = next
        }
        setClusters((previous) => (animate ? transitionMarkers(previous, next) : next))
      }

      const reconcile = () => {
        fitFrame = 0
        if (revealed) {
          return
        }
        const credit = attribution?.getBoundingClientRect()
        const usable = viewport.getBoundingClientRect()
        const info = panel.current?.getBoundingClientRect()
        const actions = controls.current?.getBoundingClientRect()
        const dock = getComputedStyle(container).getPropertyValue('--panel-dock').trim()
        const key = JSON.stringify([usable, info, actions, credit, dock])
        if (key === fittedLayout) {
          return
        }

        fittedLayout = key
        const fitted = fitCollection(
          instance,
          points,
          usable,
          info,
          actions,
          credit,
          markerSize(container),
          dock === 'bottom',
        )
        if (fitted) {
          clusterMarkers()
        } else {
          initialMarkers.current = undefined
        }
      }
      const scheduleFit = () => {
        fitFrame ||= requestAnimationFrame(reconcile)
      }
      layoutObserver = new ResizeObserver(scheduleFit)
      for (const element of [viewport, panel.current, controls.current, attribution]) {
        if (element) {
          layoutObserver.observe(element)
        }
      }

      instance.on('zoom', () => {
        if (revealed) {
          setZoomed(true)
        }
      })
      instance.on('moveend', () => {
        if (revealed) {
          clusterMarkers()
        }
      })
      instance.on('resize', () => {
        if (revealed) {
          clusterMarkers()
        }
      })
      reconcile()
      setRunning({ map: instance })
      loading.watch(instance, [], () => {
        const markers = markerLayer.current
        const ready = Boolean(
          !fitFrame &&
          initialMarkers.current &&
          initialMarkers.current === paintedMarkers.current &&
          markers &&
          [...markers.querySelectorAll('img')].every((image) => image.complete),
        )
        revealed = ready

        return ready
      })
    }

    void initialize(inline).catch(() => {
      loading.unavailable()
    })

    return () => {
      loading.dispose()
      releaseMap()
    }
  }, [hikes, t, labels])

  useLayoutEffect(() => {
    const map = running?.map
    const target = fullscreen ? fullHost.current : initialHost.current
    if (target && map) {
      return moveMapSurface(map, target, fullscreen)
    }
  }, [fullscreen, running])

  useLayoutEffect(() => {
    const map = running?.map
    if (!map) {
      return
    }
    // Keep positions on the map's render cycle. React only updates cluster membership
    // when an animation settles, so thumbnails stay anchored during it.
    const position = () => {
      positionMarkers(map, markerLayer.current, clusters)
    }
    position()
    paintedMarkers.current = clusters
    map.triggerRepaint()
    const movement = map.on('move', position)
    const resize = map.on('resize', position)

    return () => {
      movement.unsubscribe()
      resize.unsubscribe()
    }
  }, [clusters, fullscreen, running])

  const finishMotion = useCallback((key: string, motion: MarkerMotion) => {
    completedMotions.current.set(key, motion)
    if (!completionFrame.current) {
      completionFrame.current = requestAnimationFrame(() => {
        const completed = completedMotions.current
        completedMotions.current = new Map()
        completionFrame.current = 0
        setClusters((current) =>
          current.flatMap((group) => {
            if (!group.motion || completed.get(group.key) !== group.motion) {
              return [group]
            }
            return group.motion.phase === 'leaving' ? [] : [{ ...group, motion: undefined }]
          }),
        )
      })
    }
  }, [])

  useEffect(() => {
    return () => {
      cancelAnimationFrame(completionFrame.current)
      completionFrame.current = 0
    }
  }, [])

  const baseReady = Boolean(loadedMap && loadedMap === running?.map)

  return {
    host,
    fullHost,
    panel,
    controls,
    markerLayer,
    fitViewport,
    running,
    clusters,
    finishMotion,
    failed,
    baseReady,
    zoomed,
  }
}

function mapCluster(map: MapInstance, { x, y, items }: Cluster<MapHike>): MapCluster {
  return {
    center: map.unproject([x, y]).toArray(),
    items,
    key: items
      .map((item) => item.id)
      .sort()
      .join('_'),
  }
}

function positionMarkers(map: MapInstance, layer: HTMLDivElement | null, clusters: MapCluster[]) {
  if (!layer) {
    return
  }
  const { clientWidth, clientHeight } = layer
  for (const [index, cluster] of clusters.entries()) {
    const marker = layer.children.item(index) as HTMLElement | null
    if (marker) {
      const { x, y } = projectStart(map, cluster.center)
      marker.style.translate = `${String(x)}px ${String(y)}px`
      marker.style.visibility =
        x < 0 || x > clientWidth || y < 0 || y > clientHeight ? 'hidden' : ''
    }
  }
}
