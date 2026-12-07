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

import styles from './MediaControl.module.css'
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

const tones = {
  standard:
    'bg-ink/55 text-cream hover:bg-ink/80 focus-visible:bg-ink/80 aria-pressed:bg-forest aria-pressed:hover:bg-forest-dark aria-pressed:focus-visible:bg-forest-dark',
  alert:
    'bg-error text-cream hover:bg-status-error-ink focus-visible:bg-status-error-ink aria-pressed:bg-status-error-ink',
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
  tone?: keyof typeof tones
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
      className={`relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full p-0 text-base font-bold disabled:cursor-default disabled:opacity-40 ${map ? styles.map : `aria-pressed:ring-2 aria-pressed:ring-cream ${tones[tone]}`} ${compact ? 'size-10' : 'size-11'}`}
    >
      {map && pressed !== undefined && (
        <svg className={styles.ring} viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="22" pathLength="120" />
        </svg>
      )}
      <Icon
        className={compact ? 'size-4.5' : 'size-5'}
        strokeWidth="var(--icon-stroke-emphasis)"
        aria-hidden="true"
        style={rotation === undefined ? undefined : { rotate: `${String(rotation)}deg` }}
      />
    </button>
  )
  return caption ? (
    <span className="inline-flex flex-col items-center gap-1">
      {button}
      <span
        aria-hidden="true"
        className={`rounded-sm bg-map-caption px-1 text-xs font-semibold ${tone === 'alert' ? 'text-error-ink' : 'text-forest-dark'}`}
      >
        {caption}
      </span>
    </span>
  ) : (
    button
  )
}
