'use client'

import type { KeyboardEventHandler, MouseEventHandler } from 'react'

import {
  IconArrowLeft,
  IconArrowRight,
  IconCurrentLocation,
  IconRoute,
  IconPlayerPlay,
  IconPlayerStop,
  IconTent,
  IconMapPin,
  IconX,
  IconZoomIn,
  IconZoomOut,
  IconArrowsMinimize,
  IconMaximize,
  IconMinimize,
  IconNavigation,
  IconZoom,
} from '@tabler/icons-react'

import styles from './MediaControl.module.scss'
import { stageRoute } from '@/icons/OutdoorIcons'

const icons = {
  close: IconX,
  previous: IconArrowLeft,
  next: IconArrowRight,
  zoomIn: IconZoomIn,
  zoomOut: IconZoomOut,
  reset: IconArrowsMinimize,
  expand: IconMaximize,
  exitFullscreen: IconMinimize,
  compass: IconNavigation,
  zoom: IconZoom,
  center: IconCurrentLocation,
  overview: IconRoute,
  overnights: IconTent,
  outdoorFacilities: IconMapPin,
  stages: stageRoute.Icon,
  play: IconPlayerPlay,
  stop: IconPlayerStop,
}

export function MediaControl({
  action,
  label,
  caption,
  disabled = false,
  size = 'default',
  tone = 'standard',
  pressed,
  expanded,
  rotation,
  presentation = 'media',
  onClick,
  onKeyDown,
}: {
  action: keyof typeof icons
  label: string
  caption?: string
  disabled?: boolean
  size?: 'default' | 'compact'
  tone?: 'standard' | 'alert'
  pressed?: boolean
  expanded?: boolean
  rotation?: number
  presentation?: 'media' | 'map'
  onClick: MouseEventHandler<HTMLButtonElement>
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>
}) {
  const Icon = icons[action]
  const map = presentation === 'map'
  const compact = size === 'compact'

  const button = (
    <button
      type="button"
      aria-label={caption ?? label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      data-map-control={map ? tone : undefined}
      disabled={disabled}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={`${styles.control} ${map ? styles.map : styles[tone]}`}
      data-compact={compact || undefined}
    >
      {map && pressed !== undefined && (
        <svg className={styles.ring} viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="22" pathLength="120" />
        </svg>
      )}
      <Icon
        className={styles.icon}
        strokeWidth="var(--icon-stroke-emphasis)"
        aria-hidden="true"
        style={rotation === undefined ? undefined : { rotate: `${String(rotation)}deg` }}
      />
    </button>
  )

  return caption ? (
    <span className={styles.labelled}>
      {button}
      <span
        aria-hidden="true"
        className={styles.caption}
        data-alert={tone === 'alert' || undefined}
      >
        {caption}
      </span>
    </span>
  ) : (
    button
  )
}
