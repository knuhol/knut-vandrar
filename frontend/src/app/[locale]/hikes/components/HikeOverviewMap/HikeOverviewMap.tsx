'use client'

import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { useTranslations } from 'next-intl'
import { IconArrowDown, IconCheck, IconInfoCircle } from '@tabler/icons-react'
import Image from 'next/image'

import styles from './HikeOverviewMap.module.scss'
import { ClusterChooser } from './ClusterChooser'
import { MarkerPosition } from './MarkerPosition'
import { MapZoomHint } from './MapZoomHint'
import { useOverviewMap } from './useOverviewMap'
import type { MapCluster } from './overviewMarkers'
import type { Start } from './camera'

import { FALLBACK_COVER_SOURCES } from '@/api/images'
import { mapAttribution } from '@/maps/publicMap'
import mapStyles from '@/maps/PublicMap.module.scss'
import { useHikeSelection } from '@/components/HikeCard/HikeSelection'
import { Button, ButtonLink } from '@/components/Button/Button'
import { CollageHero } from '@/components/CollageHero/CollageHero'
import { MapFrame } from '@/components/MapControls/MapFrame'
import { MapLoading } from '@/components/MapControls/MapLoading/MapLoading'
import { MapCameraControls } from '@/components/MapControls/MapCameraControls'
import { useMapPanelTransition } from '@/components/MapControls/useMapPanelTransition'
import { MediaControl } from '@/components/MediaModal/MediaControl/MediaControl'
import { MediaModal } from '@/components/MediaModal/MediaModal'
import type { CollectionHike } from '@/api/hikes'
import { experienceCategories } from '@/hiking/collection'

import 'maplibre-gl/dist/maplibre-gl.css'

export type MapHike = {
  id: string
  title: string
  label: string
  year?: number
  photo?: string
  category: CollectionHike['category']
  chooserOrder: number
  start: Start
  preview: ReactNode
}

type Chooser = {
  anchor: HTMLButtonElement
  hikes: MapHike[]
  key: string
}

function markerName(hike: MapHike) {
  return hike.year ? `${hike.title} · ${String(hike.year)}` : hike.title
}

const paints = {
  long_distance: 'var(--color-hike-cluster-long-distance)',
  multi_day: 'var(--color-hike-cluster-multi-day)',
  day: 'var(--color-hike-cluster-day)',
}

function clusterPaint(hikes: MapHike[]) {
  const present = experienceCategories.filter((category) =>
    hikes.some((hike) => hike.category === category),
  )
  const colors =
    present.length > 0 ? present.map((category) => paints[category]) : ['var(--color-ink)']

  return `conic-gradient(${colors
    .map(
      (color, index) =>
        `${color} ${String((index * 100) / colors.length)}% ${String(((index + 1) * 100) / colors.length)}%`,
    )
    .join(', ')})`
}

const engravingStyle = {
  '--marker-engraving': `url("${FALLBACK_COVER_SOURCES.thumbnail}")`,
} as CSSProperties

function MarkerContents({ hike }: { hike: MapHike }) {
  return (
    <>
      <span className={styles.markerLabel} aria-hidden="true">
        <span className={styles.labelText}>{hike.label}</span>
        <span className={styles.labelText} data-compact="">
          {hike.label}
        </span>
      </span>
      <span
        className={styles.markerPicture}
        data-engraving={hike.photo ? undefined : ''}
        style={hike.photo ? undefined : engravingStyle}
      >
        {hike.photo && (
          <Image src={hike.photo} alt="" fill sizes="120px" className={styles.photo} unoptimized />
        )}
      </span>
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
}: {
  hikes: MapHike[]
  introduction: ReactNode
  browseTarget: string
}) {
  const t = useTranslations('Site.hikeCollection')
  const mapText = useTranslations('Site.map')
  const { id, select } = useHikeSelection()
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
    markerLayer,
    fitViewport,
    running,
    clusters,
    finishMotion,
    failed,
    baseReady,
    zoomed,
  } = useOverviewMap(hikes, fullscreen)
  const selected = hikes.find((hike) => hike.id === id)
  const interactive = baseReady && revealed
  const panelTransition = useMapPanelTransition(panel, panelControl, expanded, id, fullscreen)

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
          data-beneath-header={!close || undefined}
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
                      aria-label={t('clusterLabel', { count: cluster.items.length })}
                      aria-haspopup="dialog"
                      aria-expanded={chooser?.key === key}
                      style={{
                        backgroundImage: clusterPaint(cluster.items),
                      }}
                      onClick={(event) => {
                        showChooser(cluster, event)
                      }}
                    >
                      <span>{cluster.items.length}</span>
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
        <div className={styles.controls} ref={controls} inert={!interactive}>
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
        <div className={styles.panelRail}>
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
                            {t('browseAll')}
                          </Button>
                          <p className={styles.browseHint}>{t('exitFullscreenFirst')}</p>
                        </>
                      ) : (
                        <ButtonLink
                          href={{ pathname: '/hikes', hash: browseTarget }}
                          prefetch={false}
                          size="small"
                        >
                          {t('browseAll')}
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
          <div
            aria-hidden="true"
            inert
            className={`${mapStyles.creditReserve} ${styles.creditReserve}`}
            dangerouslySetInnerHTML={{
              __html: mapAttribution(mapText('terrainSources')),
            }}
          />
        </div>
        <MapZoomHint visible={revealed && baseReady && !failed && !zoomed} panel={panel} />
        {(failed || hikes.length === 0) && (
          <p className={styles.unavailable}>{t('mapUnavailable')}</p>
        )}
      </>
    )
  }

  return (
    <MapFrame id="overview-map" layout="viewport">
      <div className={styles.frame}>
        <div ref={fitViewport} className={styles.fitViewport} aria-hidden="true" />
        <div
          ref={host}
          className={styles.host}
          data-beneath-header
          inert={!interactive}
          hidden={failed}
        />
        {!failed && hikes.length > 0 && (
          <MapLoading ready={baseReady} beneathHeader onRevealed={mapRevealed} />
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
            title={t('chooseHike')}
            closeLabel={t('closeChooser')}
            onDismiss={dismissChooser}
          >
            <ul>
              {chooser.hikes.map((hike) => (
                <li key={hike.id}>
                  <button
                    type="button"
                    className={`focus-inset ${styles.chooserRow}`}
                    data-hike-category={hike.category ?? 'unknown'}
                    aria-pressed={id === hike.id}
                    onClick={() => {
                      selectHike(hike, true)
                    }}
                  >
                    {hike.photo && (
                      <span className={styles.chooserPicture}>
                        <Image
                          src={hike.photo}
                          alt=""
                          fill
                          sizes="72px"
                          className={styles.photo}
                          unoptimized
                        />
                      </span>
                    )}
                    <span className={styles.chooserText}>
                      <strong>{hike.label}</strong>
                      {hike.year != null && <span>{hike.year}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </ClusterChooser>
        )}
      </div>
    </MapFrame>
  )
}
