'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Map as MapInstance, StyleSpecification } from 'maplibre-gl'

import { addLocationLayers } from './locationLayers'
import { fitCollection } from './camera'
import { markerSize, positionMarkers, visibleClusters } from './overviewMarkers'
import { transitionMarkers, type MarkerMotion, type VisibleMarker } from './markerTransitions'
import styles from './HikeOverviewMap.module.scss'
import type { MapHike } from './HikeOverviewMap'

import { publicConfig } from '@/config/public'
import { createPublicMap, loadMapLibre, moveMapSurface } from '@/maps/publicMap'
import { initialMapLoad } from '@/maps/initialMapLoad'
import { prepareOutdoorFacilities, showLocationFacilities } from '@/maps/detailLabels'
import { motionDuration } from '@/navigation/motion'

type RunningMap = {
  map: MapInstance
  signal: AbortSignal
  showPlaces?: (excluded: ReadonlySet<string>) => () => void
}

type OverviewStyle = {
  style: StyleSpecification
  tokens: Record<string, string>
}

async function loadOverviewResources(signal: AbortSignal) {
  // The initial camera fit depends on both map geometry and the size of the translated panel.
  const [maplibre, response] = await Promise.all([
    loadMapLibre(),
    fetch(publicConfig.collectionMapUrl, { signal }),
    document.fonts.ready,
  ])
  if (!response.ok) {
    throw new Error('Could not load the hike map style')
  }
  const { style, tokens } = (await response.json()) as OverviewStyle

  return { maplibre, style, tokens }
}

export function useOverviewMap(
  hikes: MapHike[],
  fullscreen: boolean,
  detail: boolean,
  excluded: ReadonlySet<string>,
) {
  const t = useTranslations('Site.map')
  const labels = useTranslations('Site.hikeCollection')
  const host = useRef<HTMLDivElement>(null)
  const fullHost = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const layerControls = useRef<HTMLDivElement>(null)
  const markerLayer = useRef<HTMLDivElement>(null)
  const fitViewport = useRef<HTMLDivElement>(null)
  const initialMarkers = useRef<VisibleMarker<MapHike>[] | undefined>(undefined)
  const paintedMarkers = useRef<VisibleMarker<MapHike>[] | undefined>(undefined)

  const [running, setRunning] = useState<RunningMap>()
  const [places, setPlaces] = useState(false)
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
      setRunning(undefined)
      setLoadedMap(undefined)
      setClusters([])
      setZoomed(false)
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
      const { maplibre, style, tokens } = await loadOverviewResources(loading.signal)
      if (loading.signal.aborted) {
        return
      }

      const container = document.createElement('div')
      container.className = styles.canvas
      target.append(container)
      if (hikes[0].feature) {
        // The fit and collision calculations share a footprint. Measure it once after fonts load.
        const sample = document.createElement('span')
        sample.className = styles.locationLabel
        sample.style.visibility = 'hidden'
        sample.textContent = hikes.map((item) => item.label).join('\n')
        sample.style.whiteSpace = 'pre'
        container.append(sample)
        // Allow for the symbol, gap and selection checkmark.
        const width = sample.offsetWidth + 18 + 6 + (detail ? 0 : 15 + 6)
        container.style.setProperty('--marker-width', `${String(width)}px`)
        sample.remove()
      }

      let facilities: ReturnType<typeof prepareOutdoorFacilities> | undefined
      const instance = createPublicMap(
        maplibre,
        {
          container,
          cooperativeGestures: true,
          center: hikes[0].start,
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
        hikes[0].feature
          ? (style) => {
              addLocationLayers(style, hikes)
              facilities = prepareOutdoorFacilities(style, false)
            }
          : undefined,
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
        const next = visibleClusters(instance, container, hikes)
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
        const obstacles = [
          controls.current?.getBoundingClientRect(),
          layerControls.current?.getBoundingClientRect(),
          credit,
        ]
        const dock = getComputedStyle(container).getPropertyValue('--panel-dock').trim()
        const key = JSON.stringify([usable, info, obstacles, dock])

        if (key === fittedLayout) {
          return
        }

        fittedLayout = key
        if (detail && hikes[0].feature) {
          instance.fitBounds(hikes[0].feature.bounds, {
            duration: 0,
            padding: { top: 48, bottom: 48, right: 64, left: 40 },
            maxZoom: 14,
          })
          clusterMarkers()

          return
        }
        const fitted = fitCollection(
          instance,
          hikes,
          usable,
          info,
          obstacles,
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
      for (const element of [
        viewport,
        panel.current,
        controls.current,
        layerControls.current,
        attribution,
      ]) {
        if (element) {
          layoutObserver.observe(element)
        }
      }

      instance.on('zoom', () => {
        if (revealed) {
          setZoomed(true)
        }
      })
      function refreshVisibleMarkers() {
        if (revealed) {
          clusterMarkers()
        }
      }
      instance.on('moveend', refreshVisibleMarkers)
      instance.on('resize', refreshVisibleMarkers)

      reconcile()
      setFailed(false)
      const setVisible = facilities
      setRunning({
        map: instance,
        signal: loading.signal,
        showPlaces: setVisible
          ? (hidden) =>
              showLocationFacilities(
                instance,
                tokens,
                hikes.flatMap((item) =>
                  item.feature && !hidden.has(item.id) ? [item.feature] : [],
                ),
                setVisible,
                loading.signal,
              )
          : undefined,
      })
      loading.watch(instance, hikes[0].feature ? ['locations', 'location-polygons'] : [], () => {
        if (
          fitFrame ||
          !initialMarkers.current ||
          initialMarkers.current !== paintedMarkers.current
        ) {
          return false
        }

        const markers = markerLayer.current
        if (!markers) {
          return false
        }
        revealed = [...markers.querySelectorAll('img')].every((image) => image.complete)

        return revealed
      })
    }

    void initialize(inline).catch(() => {
      loading.unavailable()
    })

    return () => {
      loading.dispose()
      releaseMap()
    }
  }, [hikes, t, labels, detail])

  useLayoutEffect(() => {
    const map = running?.signal.aborted ? undefined : running?.map
    const target = fullscreen ? fullHost.current : initialHost.current
    if (target && map) {
      return moveMapSurface(map, target, fullscreen)
    }
  }, [fullscreen, running])

  useLayoutEffect(() => {
    const map = running?.signal.aborted ? undefined : running?.map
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
  useEffect(() => {
    if (places && baseReady && running && !running.signal.aborted) {
      return running.showPlaces?.(excluded)
    }
  }, [places, baseReady, running, excluded])

  return {
    host,
    fullHost,
    panel,
    controls,
    layerControls,
    markerLayer,
    fitViewport,
    running,
    clusters,
    finishMotion,
    failed,
    baseReady,
    places,
    setPlaces,
    zoomed,
  }
}
