'use client'

import { useCallback, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import type { Map } from 'maplibre-gl'

import styles from './MapCameraControls.module.scss'

import { MediaControl } from '@/components/MediaModal/MediaControl/MediaControl'
import { motionDuration } from '@/navigation/motion'

function northBearing() {
  return 0
}

function MapCompass({ map }: { map?: Map }) {
  const t = useTranslations('Site.map')
  const subscribe = useCallback(
    (update: () => void) => {
      const subscription = map?.on('rotate', update)
      return () => {
        subscription?.unsubscribe()
      }
    },
    [map],
  )
  const bearing = useSyncExternalStore(subscribe, () => map?.getBearing() ?? 0, northBearing)

  return (
    <MediaControl
      presentation="map"
      action="compass"
      label={t('resetBearing')}
      rotation={-bearing}
      disabled={!map}
      onClick={() => {
        if (map) {
          map.resetNorth({
            duration: motionDuration(map.getContainer(), '--duration-map-position'),
          })
        }
      }}
    />
  )
}

function MapZoomControl({ map }: { map?: Map }) {
  const t = useTranslations('Site.map')
  const [expanded, setExpanded] = useState(false)
  const zoomGroup = useRef<HTMLDivElement>(null)

  function dismissOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (expanded && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      zoomGroup.current?.querySelector('button')?.focus()
      setExpanded(false)
    }
  }

  return (
    <div
      ref={zoomGroup}
      className={styles.group}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setExpanded(false)
        }
      }}
    >
      <MediaControl
        presentation="map"
        action="zoom"
        label={t('zoom')}
        expanded={expanded}
        onKeyDown={dismissOnEscape}
        disabled={!map}
        onClick={() => {
          setExpanded(!expanded)
        }}
      />
      {expanded && (
        <div className={styles.options}>
          <MediaControl
            presentation="map"
            action="zoomIn"
            label={t('zoomIn')}
            onKeyDown={dismissOnEscape}
            onClick={() => map?.zoomIn()}
          />
          <MediaControl
            presentation="map"
            action="zoomOut"
            label={t('zoomOut')}
            onKeyDown={dismissOnEscape}
            onClick={() => map?.zoomOut()}
          />
        </div>
      )}
    </div>
  )
}

export function MapCameraControls({ map }: { map?: Map }) {
  return (
    <>
      <MapZoomControl map={map} />
      <MapCompass map={map} />
    </>
  )
}
