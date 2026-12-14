'use client'

import { useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'

import styles from './DynamicHikeMap.module.scss'
import { RouteMap } from './RouteMap'
import { HikeProgressPanel } from './HikeProgressPanel'
import { MapUnavailable } from './MapUnavailable'
import { ReplayControls } from './ReplayControls'
import { useHikeTracking, type TrackingOptions } from './useHikeTracking'
import type { PlannedMap } from '@/api/tracking'
import { responsiveMedia } from '@/config/breakpoints'
import type { ReplayState } from '@/hiking/replay'

interface DynamicHikeMapProps extends TrackingOptions {
  timeZone: string
  startsAt?: string
  completed?: boolean
  aborted?: boolean
  areaName?: string
  trackingUnavailable?: boolean
}

type Tracking = ReturnType<typeof useHikeTracking>

export function DynamicHikeMap(props: DynamicHikeMapProps) {
  const { replay, timeZone, draft = false, trackingUnavailable, startsAt, areaName, hikeId } = props
  const t = useTranslations('Site.map')
  const tracking = useHikeTracking(props)
  const { route, progress, showActivity } = tracking
  const panel = useProgressPanel()
  const controls = replayControls(tracking, Boolean(replay), timeZone)

  if (!route) {
    return (
      <section id="map" aria-label={t('title')}>
        {controls}
        <MapUnavailable
          trackingUnavailable={Boolean(trackingUnavailable || tracking.unavailable)}
        />
      </section>
    )
  }

  const { completed, aborted, percentage } = routePresentation(route, tracking, props)

  return (
    <section id="map" aria-label={t('title')} className={`${styles.section} section-anchor-flush`}>
      {progress?.status === 'conflict' ? (
        <p role="status" className={styles.message}>
          {t('status.conflict')}
        </p>
      ) : (
        <RouteMap
          draft={draft}
          route={route}
          progress={progress}
          trackingStages={showActivity}
          replayControl={controls}
          overnightStays={tracking.stays}
          timeZone={timeZone}
          startsAt={startsAt}
          effectiveTime={tracking.effectiveTime}
          stalePosition={!tracking.sending}
          completed={completed}
          aborted={aborted}
          areaName={areaName}
          hikeId={hikeId}
          overlayExpanded={panel.open}
          overlay={
            showActivity && (
              <HikeProgressPanel
                expanded={panel.open}
                onToggle={panel.toggle}
                progress={progress}
                total={route.total}
                percentage={percentage}
                now={tracking.effectiveTime}
                sending={tracking.sending}
              />
            )
          }
        />
      )}
    </section>
  )
}

// Prefer the latest server lifecycle. Historical playback predates the final outcome.
function routePresentation(
  route: PlannedMap,
  { progress, replaying }: Tracking,
  initial: DynamicHikeMapProps,
) {
  const completed = route.hike_status ? route.hike_status === 'completed' : initial.completed
  const aborted = route.hike_status ? route.hike_status === 'aborted' : initial.aborted
  const finished = progress?.remaining === 0 && route.total > 0

  return {
    completed: Boolean(completed && !replaying),
    aborted: Boolean(aborted && !replaying),
    percentage: finished ? 100 : Math.min(99, Math.round(progress?.percentage ?? 0)),
  }
}

function replayControls(tracking: Tracking, available: boolean, timeZone: string) {
  const { session, commands, history, historicalEnded, effectiveTime } = tracking

  if (session) {
    return (
      <ReplayControls
        operational
        enabled
        speed={session.speed}
        status={session.status}
        time={Date.parse(session.time)}
        timeZone={timeZone}
        pending={commands.pending}
        error={commands.error}
        onAction={(action) => void commands.change(action)}
      />
    )
  }

  if (!available) {
    return undefined
  }

  const playback: ReplayState['status'] = history.paused ? 'paused' : 'running'

  return (
    <ReplayControls
      enabled={history.enabled}
      speed={history.speed}
      status={historicalEnded ? 'exhausted' : playback}
      time={effectiveTime}
      timeZone={timeZone}
      onAction={history.change}
      onToggle={history.toggle}
    />
  )
}

function useProgressPanel() {
  const [statsPreference, setStatsPreference] = useState<boolean>()
  const statsDefault = useSyncExternalStore(
    subscribeProgressPanelDefault,
    progressPanelDefault,
    serverProgressPanelDefault,
  )
  const statsOpen = statsPreference ?? statsDefault

  return {
    open: statsOpen,
    toggle: () => {
      setStatsPreference(!statsOpen)
    },
  }
}

function progressPanelMedia() {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia(responsiveMedia.tablet)
    : undefined
}

function subscribeProgressPanelDefault(onChange: () => void) {
  const media = progressPanelMedia()
  media?.addEventListener('change', onChange)

  return () => {
    media?.removeEventListener('change', onChange)
  }
}

function progressPanelDefault() {
  return progressPanelMedia()?.matches ?? true
}

function serverProgressPanelDefault() {
  return false
}
