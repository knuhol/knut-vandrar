'use client'

import { useId } from 'react'
import {
  IconClock,
  IconClockExclamation,
  IconFootsteps,
  IconGauge,
  IconHistory,
  IconHourglass,
  IconWalk,
  type TablerIcon,
} from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'

import styles from './RouteMap.module.css'
import type { TrackingProgress } from '@/api/tracking'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

type MetricProps = { icon: TablerIcon; label: string; value: string }

function Metric({ icon: Icon, label, value }: MetricProps) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1 tablet:block">
      <Icon
        className="size-3.5 shrink-0 text-forest tablet:mb-1 tablet:size-4"
        aria-hidden="true"
      />
      <div className="text-sm font-semibold tablet:text-lg">{value}</div>
      <div className="basis-full text-xs text-muted">{label}</div>
    </div>
  )
}

function MetricRow({ icon: Icon, label, value }: MetricProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Icon className="size-4 text-forest" aria-hidden="true" />
      <span className="text-muted">{label}</span>
      <span className="ms-auto font-medium">{value}</span>
    </div>
  )
}

const group = 'mt-2 grid gap-2 border-t border-divider pt-2 tablet:mt-3 tablet:gap-3 tablet:pt-3'

export function HikeProgressPanel({
  expanded,
  onToggle,
  progress,
  total,
  percentage,
  elapsedTime,
  estimate,
  now,
  sending,
}: {
  expanded: boolean
  onToggle: () => void
  progress?: TrackingProgress
  total: number
  percentage: number
  elapsedTime?: string
  estimate?: { value: string; unit: 'walking' | 'days' }
  now?: number
  sending: boolean
}) {
  const t = useTranslations('Site.map')
  const format = useFormatter()
  const statsId = useId()
  const completed = progress?.completed ?? (total > 0 ? 0 : undefined)
  const {
    average_metres_per_day: average,
    current_walking_metres_per_hour: speed,
    latest_recorded_at: lastFix,
    tracking_interval_minutes: interval,
  } = progress ?? {}
  const lastFixTime = lastFix ? Date.parse(lastFix) : undefined
  const minutes =
    lastFixTime !== undefined && now !== undefined
      ? Math.max(0, Math.floor((now - lastFixTime) / 60_000))
      : undefined
  const freshness = trackingPointFreshness(minutes, interval ?? undefined)
  const trackingColor =
    freshness === 'stale'
      ? 'text-status-error-ink'
      : freshness === 'overdue'
        ? 'text-status-warning-ink'
        : 'text-muted'
  const kilometers = (meters: number) => format.number(meters / 1000, { maximumFractionDigits: 0 })

  return (
    <div className={`${styles.infoPanel} ${expanded ? styles.infoPanelExpanded : ''}`}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={t('trackingStats')}
          aria-expanded={expanded}
          aria-controls={statsId}
          onClick={onToggle}
          className="pointer-events-auto grid size-10 shrink-0 cursor-pointer place-items-center rounded-sm text-forest focus-inset"
        >
          <IconWalk className="size-5" aria-hidden="true" />
        </button>
        {expanded && (
          <>
            <strong className="min-w-0 text-forest">{t('details.progress')}</strong>
            {sending && (
              <span className="ms-auto me-2 flex items-center gap-1 text-xs font-semibold uppercase text-status-error-ink tablet:me-3">
                <span className="size-1.5 rounded-full bg-status-error" aria-hidden="true" />
                {t('details.live')}
              </span>
            )}
          </>
        )}
      </div>
      <div id={statsId} hidden={!expanded} className="px-2.5 pb-2.5 tablet:px-3 tablet:pb-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <p>
            {completed != null && (
              <strong className="text-xl tabular-nums tablet:text-3xl">
                {total > 0
                  ? kilometers(completed)
                  : format.number(completed / 1000, {
                      style: 'unit',
                      unit: 'kilometer',
                      maximumFractionDigits: 1,
                    })}
              </strong>
            )}
            {total > 0 && (
              <span className="ms-1 text-muted">
                / {format.number(Math.round(total / 1000), { style: 'unit', unit: 'kilometer' })}
              </span>
            )}
          </p>
          {total > 0 && (
            <strong className="text-lg text-forest tabular-nums tablet:text-xl">
              {format.number(percentage / 100, { style: 'percent', maximumFractionDigits: 0 })}
            </strong>
          )}
        </div>
        {total > 0 && (
          <progress
            aria-label={t('details.progress')}
            className={styles.progressTrack}
            max={100}
            value={percentage}
          />
        )}
        {(average != null || estimate || elapsedTime) && (
          <div className={group}>
            {(average != null || estimate) && (
              <div className="grid grid-cols-2 gap-2">
                {average != null && (
                  <Metric
                    icon={IconFootsteps}
                    label={t('details.average')}
                    value={t('averageHikeProgress', { kilometers: kilometers(average) })}
                  />
                )}
                {estimate && (
                  <Metric
                    icon={IconHourglass}
                    label={t(
                      estimate.unit === 'walking' ? 'details.walkingEstimate' : 'details.estimate',
                    )}
                    value={estimate.value}
                  />
                )}
              </div>
            )}
            {elapsedTime && (
              <MetricRow icon={IconClock} label={t('details.elapsed')} value={elapsedTime} />
            )}
          </div>
        )}
        {lastFixTime !== undefined && now !== undefined && (
          <div className={group}>
            {speed != null && interval != null && (
              <MetricRow
                icon={IconGauge}
                label={t('details.speed')}
                value={t('currentWalkingSpeed', {
                  speed: format.number(speed / 1000, {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  }),
                })}
              />
            )}
            {interval != null && minutes !== undefined ? (
              <div className={`flex items-start gap-2 ${trackingColor}`}>
                <IconClockExclamation className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  {freshness !== 'recent' ? (
                    <>
                      <strong className="block">{t('details.overdue')}</strong>
                      <span>{t('updateIntervalValue', { elapsed: minutes, interval })}</span>
                    </>
                  ) : (
                    t('trackingInterval', { elapsed: minutes, interval })
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-muted">
                <IconHistory className="size-4 shrink-0" aria-hidden="true" />
                {t('lastPositionUpdate', { time: format.relativeTime(lastFixTime, { now }) })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
