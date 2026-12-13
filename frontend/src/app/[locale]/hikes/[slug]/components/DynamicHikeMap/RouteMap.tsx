'use client'

import type { MouseEventHandler, ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import styles from './RouteMap.module.scss'
import { MapUnavailable } from './MapUnavailable'
import { useRouteMap, type RouteOptions } from './useRouteMap'
import { MapFrame } from '@/components/MapControls/MapFrame'
import { MapLoading } from '@/components/MapControls/MapLoading/MapLoading'
import { LiveIndicator } from '@/components/LiveIndicator/LiveIndicator'
import { MapCameraControls } from '@/components/MapControls/MapCameraControls'
import { MediaModal } from '@/components/MediaModal/MediaModal'
import { MediaControl } from '@/components/MediaModal/MediaControl/MediaControl'
import { useCharacterShortcutsEnabled } from '@/navigation/shortcutPreferences'

import 'maplibre-gl/dist/maplibre-gl.css'

interface RouteMapProps extends RouteOptions {
  draft?: boolean
  hikeId: string
  overlay?: ReactNode
  replayControl?: ReactNode
}

interface ControlsProps {
  view: ReturnType<typeof useRouteMap>
  overlay?: ReactNode
  replayControl?: ReactNode
  hasPosition: boolean
  close?: MouseEventHandler<HTMLButtonElement>
}

export function RouteMap(props: RouteMapProps) {
  const { draft = false, hikeId, progress, stalePosition = false, overlay, replayControl } = props
  const t = useTranslations('Site.map')
  const characterShortcutsEnabled = useCharacterShortcutsEnabled()
  const view = useRouteMap(props)
  const { camera, revealed, failed, positionSample } = view
  const { host, fullscreenHost, mapFrame, fullscreen, showWholeTrail, closeFullscreen } = camera

  if (failed) {
    return <MapUnavailable draft={draft} hikeId={hikeId} />
  }

  const controls = { view, overlay, replayControl, hasPosition: Boolean(progress?.position) }

  return (
    <MapFrame ref={mapFrame}>
      <div ref={host} className={styles.mapHost} inert={!revealed} />
      <RouteControls {...controls} />
      <MapLoading ready={revealed} />
      {progress?.position && !stalePosition && (
        <div ref={positionSample} aria-hidden="true" className={styles.measurement}>
          <LiveIndicator size="map" />
        </div>
      )}
      {fullscreen && (
        <MediaModal
          title={t('title')}
          closeLabel={t('close')}
          keyboardShortcuts={characterShortcutsEnabled ? '0' : undefined}
          onKeyDown={(event) => {
            if (
              characterShortcutsEnabled &&
              event.key === '0' &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              event.preventDefault()
              showWholeTrail()
            }
          }}
          onClose={closeFullscreen}
        >
          {(close) => (
            <>
              <RouteControls {...controls} close={close} />
              <div ref={fullscreenHost} className={styles.fullscreenHost} />
            </>
          )}
        </MediaModal>
      )}
    </MapFrame>
  )
}

function RouteControls({ view, overlay, replayControl, hasPosition, close }: ControlsProps) {
  const t = useTranslations('Site.map')
  const { readyMap, revealed, camera } = view
  const { fullscreen, openFullscreen, showWholeTrail, summaryRef, toggleControlsRef } = camera
  const expanded = close !== undefined
  const active = fullscreen === expanded

  const summary = overlay && (
    <div ref={summaryRef} className={styles.summary}>
      {overlay}
    </div>
  )

  return (
    <div
      className={
        expanded ? `${styles.controlFrame} ${styles.fullscreenControls}` : styles.controlFrame
      }
      data-ready={revealed || undefined}
      inert={!revealed}
    >
      <div className={styles.actions}>
        {close ? (
          <MediaControl presentation="map" action="close" label={t('close')} onClick={close} />
        ) : (
          <MediaControl
            presentation="map"
            action="expand"
            label={t('open')}
            onClick={openFullscreen}
          />
        )}
        {active && (
          <>
            <MapCameraControls map={readyMap} />
            <MediaControl
              presentation="map"
              action="overview"
              label={t('showWholeTrail')}
              onClick={showWholeTrail}
            />
          </>
        )}
      </div>
      {active && (
        <>
          {summary}
          <div ref={toggleControlsRef} className={styles.toggles}>
            {replayControl && <div className={styles.replayControls}>{replayControl}</div>}
            <LayerControls view={view} hasPosition={hasPosition} />
          </div>
        </>
      )}
    </div>
  )
}

function LayerControls({ view, hasPosition }: Pick<ControlsProps, 'view' | 'hasPosition'>) {
  const t = useTranslations('Site.map')
  const { camera, layers, readyMap } = view
  const { outdoorFacilitiesVisible, stagesAvailable, stageMode, overnightsEnabled, hasStays } =
    layers

  return (
    <div className={styles.layerControls}>
      <MediaControl
        presentation="map"
        action="outdoorFacilities"
        label={t('outdoorFacilities')}
        caption={t('toggleLabels.places')}
        pressed={outdoorFacilitiesVisible}
        disabled={!readyMap}
        onClick={layers.toggleFacilities}
      />
      {stagesAvailable && (
        <span data-stage-toggle="">
          <MediaControl
            presentation="map"
            action="stages"
            label={t('stageMode')}
            caption={t('toggleLabels.stages')}
            pressed={stageMode}
            disabled={!readyMap}
            onClick={layers.toggleStages}
          />
        </span>
      )}
      {hasStays && (
        <MediaControl
          presentation="map"
          action="overnights"
          label={t('overnights')}
          caption={t('toggleLabels.nights')}
          pressed={overnightsEnabled}
          disabled={!readyMap}
          onClick={layers.toggleOvernights}
        />
      )}
      {hasPosition && (
        <MediaControl
          presentation="map"
          action="center"
          label={t('followPosition')}
          caption={t('toggleLabels.position')}
          disabled={!readyMap}
          pressed={camera.following}
          onClick={camera.toggleFollowing}
        />
      )}
    </div>
  )
}
