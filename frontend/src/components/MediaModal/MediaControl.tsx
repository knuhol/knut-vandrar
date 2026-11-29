'use client'

import {
  IconArrowLeft,
  IconArrowRight,
  IconCurrentLocation,
  IconRoute,
  IconPlayerPlay,
  IconPlayerStop,
  IconTent,
  IconX,
  IconZoomIn,
  IconZoomOut,
  IconArrowsMinimize,
  IconMaximize,
} from '@tabler/icons-react'

const icons = {
  close: IconX,
  previous: IconArrowLeft,
  next: IconArrowRight,
  zoomIn: IconZoomIn,
  zoomOut: IconZoomOut,
  reset: IconArrowsMinimize,
  expand: IconMaximize,
  center: IconCurrentLocation,
  overview: IconRoute,
  overnights: IconTent,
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
  disabled = false,
  size = 'default',
  tone = 'standard',
  pressed,
  onClick,
}: {
  action: keyof typeof icons
  label: string
  disabled?: boolean
  size?: 'default' | 'compact'
  tone?: keyof typeof tones
  pressed?: boolean
  onClick: () => void
}) {
  const Icon = icons[action]
  const compact = size === 'compact'

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full p-0 text-base font-bold disabled:cursor-default disabled:opacity-40 aria-pressed:ring-2 aria-pressed:ring-cream ${tones[tone]} ${compact ? 'size-10' : 'size-11'}`}
    >
      <Icon
        className={compact ? 'size-4.5' : 'size-5'}
        strokeWidth="var(--icon-stroke-emphasis)"
        aria-hidden="true"
      />
    </button>
  )
}
