'use client'

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { useTranslations } from 'next-intl'
import { IconArrowDown, IconCheck, IconInfoCircle } from '@tabler/icons-react'
import Image from 'next/image'

import route from '../../[slug]/components/DynamicHikeMap/RouteMap.module.scss'
import { bindLocations, coversMostOfMap, locationSource } from './locationLayers'
import styles from './HikeOverviewMap.module.scss'
import { ClusterChooser } from './ClusterChooser'
import { MarkerPosition } from './MarkerPosition'
import { MapZoomHint } from './MapZoomHint'
import { useOverviewMap } from './useOverviewMap'
import { clusterPaint, type MapCluster } from './overviewMarkers'
import type { Start } from './camera'
import { LABEL_CONNECTOR } from './clusters'
import type { Geometry } from '@/locations/geometry'

import { fallbackCoverFor } from '@/api/images'
import { mapAttribution } from '@/maps/publicMap'
import mapStyles from '@/maps/PublicMap.module.scss'
import { useHikeSelection } from '@/components/HikeCard/HikeSelection'
import { LocationSymbol } from '@/components/LocationCard/LocationCard'
import { Button, ButtonLink } from '@/components/Button/Button'
import { CollageHero } from '@/components/CollageHero/CollageHero'
import { MapFrame } from '@/components/MapControls/MapFrame'
import { MapLoading } from '@/components/MapControls/MapLoading/MapLoading'
import { MapCameraControls } from '@/components/MapControls/MapCameraControls'
import { useMapPanelTransition } from '@/components/MapControls/useMapPanelTransition'
import { MediaControl } from '@/components/MediaModal/MediaControl/MediaControl'
import { MediaModal } from '@/components/MediaModal/MediaModal'
import type { CollectionHike } from '@/api/hikes'

import 'maplibre-gl/dist/maplibre-gl.css'

const NONE = new Set<string>()

export type MapHike = {
  id: string
  title: string
  label: string
  year?: number
  photo?: string
  mountainLocation?: boolean
  category: CollectionHike['category']
  chooserOrder: number
  start: Start
  preview: ReactNode
  feature?: {
    bounds: [Start, Start]
    geometry: Geometry
    color: string
    surface: string
    area: number
  }
}

type Chooser = {
  anchor: HTMLButtonElement
  hikes: MapHike[]
  key: string
}

function markerName(hike: MapHike) {
  return hike.year ? `${hike.title} · ${String(hike.year)}` : hike.title
}

function MapPicture({ hike, chooser = false }: { hike: MapHike; chooser?: boolean }) {
  const [failed, setFailed] = useState(false)
  const photo = failed ? undefined : hike.photo
  const { thumbnail } = fallbackCoverFor(hike.mountainLocation)
  const engraving = { '--marker-engraving': `url("${thumbnail}")` } as CSSProperties

  return (
    <span
      className={chooser ? styles.chooserPicture : styles.markerPicture}
      data-engraving={photo ? undefined : ''}
      style={photo ? undefined : engraving}
    >
      {photo && (
        <Image
          src={photo}
          alt=""
          fill
          sizes={chooser ? '72px' : '120px'}
          className={styles.photo}
          onError={() => {
            setFailed(true)
          }}
          unoptimized
        />
      )}
    </span>
  )
}

function MarkerContents({ hike }: { hike: MapHike }) {
  return (
    <>
      <span className={styles.markerLabel} aria-hidden="true">
        <span className={styles.labelText}>{hike.label}</span>
        <span className={styles.labelText} data-compact="">
          {hike.label}
        </span>
      </span>
      <MapPicture hike={hike} />
      <span className={styles.markerCheck} aria-hidden="true">
        <IconCheck stroke={2.25} />
      </span>
    </>
  )
}

export function HikeOverviewMap({
  hikes,
  introduction,
  browseTarget,
  locations = false,
  excluded = NONE,
  detail = false,
  geometryPending = false,
  onMovingChange,
  onPopupChange,
}: {
  hikes: MapHike[]
  introduction: ReactNode
  browseTarget: string
  locations?: boolean
  detail?: boolean
  geometryPending?: boolean
  onMovingChange?: (moving: boolean) => void
  onPopupChange?: (open: boolean) => void
  excluded?: ReadonlySet<string>
}) {
  const t = useTranslations('Site.hikeCollection')
  const copy = useTranslations(locations ? 'Site.locations' : 'Site.hikeCollection')
  const mapText = useTranslations('Site.map')
  const kind = useTranslations('Site.locationKind')
  const { id, select } = useHikeSelection()
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const [hovered, setHovered] = useState<MapHike>()
  const [expanded, setExpanded] = useState(true)
  const [initialEntrance, setInitialEntrance] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const mapRevealed = useCallback(() => {
    setRevealed(true)
  }, [])
  const [chooser, setChooser] = useState<Chooser | null>(null)
  const panelControl = useRef<HTMLButtonElement>(null)
  const {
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
  } = useOverviewMap(hikes, fullscreen, detail, excluded)
  const selected = hikes.find((hike) => hike.id === id)
  const interactive = baseReady && revealed
  const panelTransition = useMapPanelTransition(panel, panelControl, expanded, id, fullscreen)
  const map = running?.map
  useEffect(() => {
    onPopupChange?.(fullscreen || chooser !== null)
  }, [chooser, fullscreen, onPopupChange])
  useEffect(() => {
    if (!map || !onMovingChange) {
      return
    }
    const start = map.on('movestart', () => {
      onMovingChange(true)
    })
    const end = map.on('moveend', () => {
      onMovingChange(false)
    })
    onMovingChange(map.isMoving())

    return () => {
      start.unsubscribe()
      end.unsubscribe()
      onMovingChange(false)
    }
  }, [map, onMovingChange])

  function selectHike(hike: MapHike, fromChooser = false) {
    panelTransition.capture()
    setInitialEntrance(false)
    setExpanded(true)
    select(hike.id === id ? null : hike.id)
    if (fromChooser) {
      setChooser(null)
      panelControl.current?.focus({ preventScroll: true })
    }
  }

  const selectFeature = useEffectEvent((item: MapHike) => {
    selectHike(item)
  })
  useEffect(() => {
    // On a data refresh React cleans up the previous map before running this
    // effect, while the render can still hold its last ready state.
    if (!locations || !running || running.signal.aborted || !baseReady) {
      return
    }
    const visible = new Set(
      clusters
        .filter((group) => group.items.length === 1 && group.motion?.phase !== 'leaving')
        .map((group) => group.items[0].id),
    )
    for (const [index, item] of hikes.entries()) {
      running.map.setFeatureState(
        { source: locationSource(item), id: index },
        {
          visible: visible.has(item.id),
          excluded: excluded.has(item.id),
        },
      )
    }
    if (!detail) {
      return bindLocations(
        running.map,
        hikes,
        visible,
        excluded,
        (item) => {
          selectFeature(item)
        },
        setHovered,
        pointer,
      )
    }
  }, [locations, running, baseReady, clusters, hikes, excluded, detail, fullscreen])

  // Cluster updates also refresh stationary hover after the camera settles.
  useEffect(() => {
    if (!hovered || !running || running.signal.aborted) {
      return
    }
    const index = hikes.indexOf(hovered)
    if (index < 0 || excluded.has(hovered.id)) {
      return
    }
    const geometry = hovered.feature?.geometry
    if (geometry?.type === 'Polygon') {
      const viewport = (fullscreen ? fullHost : fitViewport).current
      if (
        viewport &&
        coversMostOfMap(running.map, geometry.coordinates, viewport.getBoundingClientRect())
      ) {
        return
      }
    }
    const feature = { source: locationSource(hovered), id: index }
    running.map.setFeatureState(feature, { hover: true })

    return () => {
      if (!running.signal.aborted) {
        running.map.setFeatureState(feature, { hover: false })
      }
    }
  }, [hovered, running, hikes, excluded, clusters, fullscreen, fullHost, fitViewport])

  const dismissChooser = useCallback(
    (restoreFocus: boolean) => {
      if (restoreFocus) {
        chooser?.anchor.focus({ preventScroll: true })
      }
      setChooser(null)
    },
    [chooser],
  )

  function showChooser(cluster: MapCluster, event: MouseEvent<HTMLButtonElement>) {
    if (chooser?.key === cluster.key) {
      dismissChooser(true)
      return
    }
    setChooser({
      anchor: event.currentTarget,
      hikes: cluster.items.toSorted((a, b) => a.chooserOrder - b.chooserOrder),
      key: cluster.key,
    })
  }

  function renderOverlay(close?: (event: MouseEvent<HTMLButtonElement>) => void) {
    return (
      <>
        <div
          className={styles.markers}
          data-beneath-header={(!detail && !close) || undefined}
          ref={markerLayer}
          inert={!interactive}
          onLoadCapture={() => {
            running?.map.triggerRepaint()
          }}
          onErrorCapture={() => {
            running?.map.triggerRepaint()
          }}
        >
          {!failed &&
            clusters.map((cluster) => {
              const hike = cluster.items[0]
              const clustered = cluster.items.length > 1
              const { key } = cluster

              return (
                <MarkerPosition
                  key={key}
                  id={key}
                  motion={cluster.motion}
                  finish={finishMotion}
                  map={running?.map}
                >
                  {clustered ? (
                    <button
                      className={styles.cluster}
                      type="button"
                      aria-label={copy('clusterLabel', { count: cluster.items.length })}
                      disabled={cluster.items.every((item) => excluded.has(item.id))}
                      aria-haspopup="dialog"
                      aria-expanded={chooser?.key === key}
                      style={{
                        backgroundImage: clusterPaint(cluster.items, excluded),
                      }}
                      onClick={(event) => {
                        showChooser(cluster, event)
                      }}
                    >
                      <span>{cluster.items.length}</span>
                    </button>
                  ) : hike.feature ? (
                    <button
                      type="button"
                      className={styles.locationLabel}
                      data-side={cluster.side}
                      data-trail={hike.feature.geometry.type === 'MultiLineString' || undefined}
                      style={
                        {
                          '--feature': hike.feature.surface,
                          '--leader': `${String(LABEL_CONNECTOR)}px`,
                        } as CSSProperties
                      }
                      aria-pressed={detail ? undefined : id === hike.id}
                      data-hover={hovered === hike || undefined}
                      onMouseEnter={(event) => {
                        if (
                          window.matchMedia('(hover: hover)').matches &&
                          !event.currentTarget.disabled
                        ) {
                          setHovered(hike)
                        }
                      }}
                      onMouseLeave={() => {
                        setHovered(undefined)
                      }}
                      disabled={detail || excluded.has(hike.id)}
                      data-excluded={excluded.has(hike.id) || undefined}
                      onClick={() => {
                        selectHike(hike)
                      }}
                    >
                      <LocationSymbol trail={hike.feature.geometry.type === 'MultiLineString'} />
                      {hike.label}
                      {!detail && (
                        <span className={styles.locationTick}>
                          <IconCheck size={15} stroke={2.25} aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  ) : (
                    <button
                      className={styles.marker}
                      type="button"
                      data-hike-category={hike.category ?? 'unknown'}
                      aria-label={markerName(hike)}
                      aria-pressed={id === hike.id}
                      onClick={() => {
                        selectHike(hike)
                      }}
                    >
                      <MarkerContents hike={hike} />
                    </button>
                  )}
                </MarkerPosition>
              )
            })}
        </div>
        <div className={close && locations ? route.fullscreenControls : undefined}>
          <div
            className={locations ? route.actions : styles.controls}
            ref={controls}
            inert={!interactive}
          >
            <MediaControl
              presentation="map"
              action={close ? 'close' : 'expand'}
              label={mapText(close ? 'close' : 'open')}
              disabled={!interactive && !close}
              onClick={
                close ??
                (() => {
                  setChooser(null)
                  setInitialEntrance(false)
                  setFullscreen(true)
                })
              }
            />
            <MapCameraControls map={interactive ? running?.map : undefined} />
          </div>
          <div className={styles.panelRail} data-places={locations || undefined}>
            {locations && (
              <div className={`${route.toggles} ${styles.places}`} inert={!interactive}>
                <div ref={layerControls} className={route.layerControls}>
                  <MediaControl
                    presentation="map"
                    action="outdoorFacilities"
                    label={mapText('outdoorFacilities')}
                    caption={mapText('toggleLabels.places')}
                    pressed={places}
                    disabled={!interactive}
                    onClick={() => {
                      setPlaces((current) => !current)
                    }}
                  />
                </div>
              </div>
            )}
            {!detail && (
              <div
                ref={panel}
                className={styles.panel}
                data-minimised={!expanded || undefined}
                data-preview={selected ? '' : undefined}
                inert={!interactive && !failed && hikes.length > 0}
              >
                <div
                  ref={panelTransition.content}
                  className={styles.panelContent}
                  id={close ? 'overview-fullscreen-panel' : 'overview-inline-panel'}
                  hidden={!expanded}
                >
                  {selected ? (
                    selected.preview
                  ) : (
                    <div
                      className={initialEntrance ? 'content-enter' : undefined}
                      onAnimationEnd={() => {
                        setInitialEntrance(false)
                      }}
                    >
                      <CollageHero placement="map">
                        {introduction}
                        <div className={styles.browseAction}>
                          {fullscreen ? (
                            <>
                              <Button disabled size="small">
                                {copy('browseAll')}
                              </Button>
                              <p className={styles.browseHint}>{t('exitFullscreenFirst')}</p>
                            </>
                          ) : (
                            <ButtonLink
                              href={{
                                pathname: locations ? '/locations' : '/hikes',
                                hash: browseTarget,
                              }}
                              prefetch={false}
                              size="small"
                            >
                              {copy('browseAll')}
                              <IconArrowDown className={styles.browseIcon} aria-hidden="true" />
                            </ButtonLink>
                          )}
                        </div>
                      </CollageHero>
                    </div>
                  )}
                </div>
                <button
                  className={`focus-inset ${styles.panelControl}`}
                  ref={panelControl}
                  type="button"
                  aria-label={t(expanded ? 'collapsePanel' : 'expandPanel')}
                  aria-expanded={expanded}
                  aria-controls={close ? 'overview-fullscreen-panel' : 'overview-inline-panel'}
                  data-keyboard-focus-only=""
                  onClick={() => {
                    panelTransition.capture()
                    setInitialEntrance(false)
                    setExpanded(!expanded)
                  }}
                >
                  <IconInfoCircle aria-hidden="true" />
                </button>
              </div>
            )}
            <div
              aria-hidden="true"
              inert
              className={`${mapStyles.creditReserve} ${styles.creditReserve}`}
              dangerouslySetInnerHTML={{
                __html: mapAttribution(mapText('terrainSources')),
              }}
            />
          </div>
        </div>
        {!detail && (
          <MapZoomHint
            text={copy('zoomHint')}
            markers={locations ? markerLayer : undefined}
            visible={revealed && baseReady && !failed && !zoomed}
            panel={panel}
          />
        )}
        {(failed || (hikes.length === 0 && !geometryPending)) && (
          <p role="status" className={styles.unavailable}>
            {t('mapUnavailable')}
          </p>
        )}
      </>
    )
  }

  return (
    <MapFrame
      id={detail ? 'location-map' : 'overview-map'}
      layout={detail ? 'location' : 'viewport'}
    >
      <div
        className={styles.frame}
        data-locations={locations || undefined}
        data-detail={detail || undefined}
      >
        <div ref={fitViewport} className={styles.fitViewport} aria-hidden="true" />
        <div
          ref={host}
          className={styles.host}
          data-beneath-header={!detail || undefined}
          inert={!interactive}
          hidden={failed}
        />
        {!failed && (hikes.length > 0 || geometryPending) && (
          <MapLoading ready={baseReady} beneathHeader={!detail} onRevealed={mapRevealed} />
        )}
        {!fullscreen && renderOverlay()}
        {fullscreen && (
          <MediaModal
            title={t('overviewMap')}
            closeLabel={mapText('close')}
            onClose={() => {
              setChooser(null)
              setFullscreen(false)
              requestAnimationFrame(() =>
                controls.current?.querySelector('button')?.focus({ preventScroll: true }),
              )
            }}
          >
            {(close) => (
              <>
                <div ref={fullHost} className={styles.host} />
                {renderOverlay(close)}
              </>
            )}
          </MediaModal>
        )}
        {chooser && running && (
          <ClusterChooser
            anchor={chooser.anchor}
            map={running.map}
            title={copy('chooseHike')}
            closeLabel={copy('closeChooser')}
            onDismiss={dismissChooser}
          >
            {chooser.hikes.map((hike) => (
              <li key={hike.id}>
                <button
                  type="button"
                  className={`focus-inset ${styles.chooserRow}`}
                  disabled={excluded.has(hike.id)}
                  data-hike-category={hike.category ?? 'unknown'}
                  style={
                    hike.feature
                      ? ({ '--hike-title': hike.feature.surface } as CSSProperties)
                      : undefined
                  }
                  aria-pressed={id === hike.id}
                  onClick={() => {
                    selectHike(hike, true)
                  }}
                >
                  <MapPicture hike={hike} chooser />
                  <span className={styles.chooserText}>
                    <strong>{hike.label}</strong>
                    {hike.feature && (
                      <span>
                        {kind(hike.feature.geometry.type === 'Polygon' ? 'area' : 'trail')}
                      </span>
                    )}
                    {hike.year != null && <span>{hike.year}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ClusterChooser>
        )}
      </div>
    </MapFrame>
  )
}
