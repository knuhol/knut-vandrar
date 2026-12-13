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

import styles from './HikeProgressPanel.module.scss'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import type { TrackingProgress } from '@/api/tracking'
import { hikeProgressStatistics } from '@/hiking/stats'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

type MetricProps = { icon: TablerIcon; label: string; value: string }

function Metric({ icon: Icon, label, value }: MetricProps) {
  return (
    <div className={styles.metric}>
      <Icon className={styles.metricIcon} aria-hidden="true" />
      <div className={styles.metricValue}>{value}</div>
      <div className={styles.metricLabel}>{label}</div>
    </div>
  )
}

function MetricRow({ icon: Icon, label, value }: MetricProps) {
  return (
    <div className={styles.metricRow}>
      <Icon className={styles.rowIcon} aria-hidden="true" />
      <span className={styles.rowLabel}>{label}</span>
      <span className={styles.rowValue}>{value}</span>
    </div>
  )
}

export function HikeProgressPanel({
  expanded,
  onToggle,
  progress,
  total,
  percentage,
  now,
  sending,
}: {
  expanded: boolean
  onToggle: () => void
  progress?: TrackingProgress
  total: number
  percentage: number
  now?: number
  sending: boolean
}) {
  const t = useTranslations('Site.map')
  const format = useFormatter()
  const statsId = useId()
  const completed = progress?.completed ?? (total > 0 ? 0 : undefined)
  const { latest_recorded_at: lastFix, tracking_interval_minutes: interval } = progress ?? {}
  const { averageProgress, elapsedTime, estimate, walkingSpeed } = hikeProgressStatistics(
    progress,
    now,
    progress?.remaining === 0 && total > 0,
    t,
    format.number,
  )

  const lastFixTime = lastFix ? Date.parse(lastFix) : undefined
  let minutes: number | undefined
  if (lastFixTime !== undefined && now !== undefined) {
    const elapsedMs = now - lastFixTime
    minutes = Math.max(0, Math.floor(elapsedMs / 60_000))
  }

  const freshness = trackingPointFreshness(minutes, interval ?? undefined)
  const kilometers = (meters: number) => format.number(meters / 1000, { maximumFractionDigits: 0 })

  return (
    <div className={`${styles.infoPanel} ${expanded ? styles.infoPanelExpanded : ''}`}>
      <div className={styles.header}>
        <button
          type="button"
          aria-label={t('trackingStats')}
          aria-expanded={expanded}
          aria-controls={statsId}
          onClick={onToggle}
          className={`${styles.disclosure} focus-inset`}
        >
          <IconWalk className={styles.disclosureIcon} aria-hidden="true" />
        </button>
        {expanded && (
          <>
            <strong className={styles.title}>{t('details.progress')}</strong>
            {sending && (
              <span className={styles.progressLiveBadge}>
                <PublicHikeStatus status="live" />
              </span>
            )}
          </>
        )}
      </div>
      <div id={statsId} hidden={!expanded} className={styles.content}>
        <div className={styles.distance}>
          <p>
            {completed != null && (
              <strong className={styles.completed}>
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
              <span className={styles.total}>
                / {format.number(Math.round(total / 1000), { style: 'unit', unit: 'kilometer' })}
              </span>
            )}
          </p>
          {total > 0 && (
            <strong className={styles.percentage}>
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
        {progress && !lastFix && (
          <p role="status" className={styles.unavailable}>
            {t('trackingUnavailable')}
          </p>
        )}
        {(averageProgress || estimate || elapsedTime) && (
          <div className={styles.group}>
            {(averageProgress || estimate) && (
              <div className={styles.metrics}>
                {averageProgress && (
                  <Metric
                    icon={IconFootsteps}
                    label={t('details.average')}
                    value={averageProgress}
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
          <div className={styles.group}>
            {walkingSpeed && (
              <MetricRow icon={IconGauge} label={t('details.speed')} value={walkingSpeed} />
            )}
            {interval != null && minutes !== undefined ? (
              <div className={styles.freshness} data-freshness={freshness}>
                <IconClockExclamation className={styles.clockIcon} aria-hidden="true" />
                <div>
                  {freshness !== 'recent' ? (
                    <>
                      <strong className={styles.overdue}>{t('details.overdue')}</strong>
                      <span>{t('updateIntervalValue', { elapsed: minutes, interval })}</span>
                    </>
                  ) : (
                    t('trackingInterval', { elapsed: minutes, interval })
                  )}
                </div>
              </div>
            ) : (
              <div className={styles.history}>
                <IconHistory className={styles.historyIcon} aria-hidden="true" />
                {t('lastPositionUpdate', { time: format.relativeTime(lastFixTime, { now }) })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
