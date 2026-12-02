'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'

import { RouteMap } from './RouteMap'
import { HikeProgressPanel } from './HikeProgressPanel'
import { MapUnavailable } from './MapUnavailable'
import { ReplayControls } from './ReplayControls'

import {
  overnightsClient,
  trackingClient,
  type OvernightStay,
  type PlannedMap,
  type TrackingProgress,
  type TrackingReplay,
} from '@/api/tracking'
import { responsiveMedia } from '@/config/breakpoints'
import { publicConfig } from '@/config/public'
import {
  defaultReplaySpeed,
  replayPath,
  replayRefreshMs,
  replaySpeed,
  replayTime,
  type ReplayAction,
  type ReplayState,
} from '@/hiking/replay'
import { formatElapsedHikeTime } from '@/hiking/stats'

import { isSendingLive, liveRefreshMs, usePublishHikeActivity } from '@/components/HikeActivity'

const publicClient = trackingClient(publicConfig.apiBaseUrl)
const draftClient = trackingClient(publicConfig.apiBaseUrl, true)
const getPublicOvernights = overnightsClient(publicConfig.apiBaseUrl)
const getDraftOvernights = overnightsClient(publicConfig.apiBaseUrl, true)
const minuteMs = 60_000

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

export function DynamicHikeMap({
  draft = false,
  hikeId,
  hikeSlug,
  route: initialRoute,
  ongoing,
  replay: availableReplay,
  operational,
  overnightStays,
  timeZone,
  startsAt,
  completed: hikeCompleted = false,
  aborted = false,
  areaName,
  hasMapShareCard,
}: {
  draft?: boolean
  hikeId: string
  hikeSlug?: string
  route?: PlannedMap
  ongoing?: boolean
  overnightStays: OvernightStay[]
  timeZone: string
  startsAt?: string
  replay?: TrackingReplay
  operational?: ReplayState
  completed?: boolean
  aborted?: boolean
  areaName?: string
  hasMapShareCard?: boolean
}) {
  const client = draft ? draftClient : publicClient
  const getOvernights = draft ? getDraftOvernights : getPublicOvernights
  const t = useTranslations('Site.map')
  const [statsPreference, setStatsPreference] = useState<boolean>()
  const statsDefault = useSyncExternalStore(
    subscribeProgressPanelDefault,
    progressPanelDefault,
    serverProgressPanelDefault,
  )
  const statsOpen = statsPreference ?? statsDefault
  const [route, setRoute] = useState(initialRoute)
  const [session, setSession] = useState(operational)
  const [commandPending, setCommandPending] = useState(false)
  const [commandError, setCommandError] = useState('')
  const [commandRevision, setCommandRevision] = useState(0)
  const [historicalSpeed, setHistoricalSpeed] = useState<number>(defaultReplaySpeed)
  const [historicalPaused, setHistoricalPaused] = useState(false)
  const [historicalEnded, setHistoricalEnded] = useState(false)
  const clockAnchor = useRef<{ at: number; anchored: number | null; speed: number } | null>(null)
  const hasOperationalReplay = Boolean(operational)
  const routeRevision = route?.revision
  const [replayEnabled, setReplayEnabled] = useState(
    Boolean(availableReplay) && overnightStays.length === 0,
  )
  const replay = replayEnabled ? availableReplay : undefined
  const [liveStays, setLiveStays] = useState(overnightStays)
  const [replayStays, setReplayStays] = useState<OvernightStay[]>([])
  const [trackingEnded, setTrackingEnded] = useState(false)
  const [progress, setProgress] = useState<TrackingProgress | undefined>(replay?.progress)
  const replayStart = replay ? Date.parse(replay.start) : undefined
  const replayEnd = replay ? Date.parse(replay.end) : undefined
  const [effectiveTime, setEffectiveTime] = useState(
    operational ? Date.parse(operational.time) : replayStart,
  )

  useEffect(() => {
    if ((!ongoing || trackingEnded) && replayStart === undefined) {
      return
    }
    if (replayStart !== undefined && clockAnchor.current === null) {
      clockAnchor.current = {
        at: replayStart,
        anchored: performance.now(),
        speed: defaultReplaySpeed,
      }
    }
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      const clock =
        clockAnchor.current && replayStart !== undefined && replayEnd !== undefined
          ? replayTime(clockAnchor.current, replayEnd, performance.now())
          : undefined
      let replayFinished = false
      try {
        if (clock !== undefined) {
          const response = await client['/api/hikes/{hike_id}/tracking-replay'].get({
            params: { hike_id: hikeId },
            query: { at: new Date(clock).toISOString() },
            signal: controller.signal,
          })
          if (!response.ok) {
            throw new Error('Tracking request failed')
          }
          const result = await response.json()
          if (!controller.signal.aborted) {
            setProgress(result.progress)
            setReplayStays(result.overnight_stays)
            setEffectiveTime(clock)
            replayFinished = clock === replayEnd
            setHistoricalEnded(replayFinished)
          }
          return
        }
        const params = { hike_id: hikeId }
        const options = { params, signal: controller.signal }
        const staysRequest = getOvernights(hikeId, controller.signal).catch(() => undefined)
        const sessionRequest = hasOperationalReplay
          ? client['/api/hikes/{hike_id}/operational-replay'].get(options).catch(() => undefined)
          : undefined
        const result = await client['/api/hikes/{hike_id}/tracking-progress'].get(options)
        const status = await sessionRequest
        const currentSession = status?.ok ? await status.json() : undefined
        const stays = await staysRequest
        controller.signal.throwIfAborted()
        if (stays) {
          setLiveStays(stays)
        }
        if (hasOperationalReplay && (currentSession || status?.status === 404)) {
          setSession(currentSession)
        }
        if (currentSession) {
          setEffectiveTime(Date.parse(currentSession.time))
        }
        if (result.status === 404 && currentSession) {
          // A tracking-only replay has no geometry until its first valid fix.
          return
        }
        if (result.status === 404) {
          const finalMap = await client['/api/hikes/{hike_id}/planned-map'].get(options)
          if (finalMap.ok) {
            const replacement = await finalMap.json()
            controller.signal.throwIfAborted()
            setRoute(replacement)
          } else if (finalMap.status !== 404) {
            throw new Error('Could not refresh the final map')
          }
          controller.signal.throwIfAborted()
          setTrackingEnded(true)
          setProgress(undefined)
          return
        }
        if (!result.ok) {
          throw new Error('Tracking request failed')
        }
        const update = await result.json()
        if (update.revision !== routeRevision) {
          const response = await client['/api/hikes/{hike_id}/planned-map'].get(options)
          if (!response.ok) {
            throw new Error('Tracking request failed')
          }
          const replacement = await response.json()
          controller.signal.throwIfAborted()
          setRoute(replacement)
        }
        controller.signal.throwIfAborted()
        setProgress(update)
        if (!hasOperationalReplay) {
          setEffectiveTime(Date.now())
        }
      } catch {
        // Preserve the last position and retry at the normal refresh interval.
      } finally {
        if (
          !controller.signal.aborted &&
          !replayFinished &&
          (!historicalPaused || clock === undefined)
        ) {
          timer = globalThis.setTimeout(
            () => void refresh(),
            clock === undefined && !hasOperationalReplay ? liveRefreshMs : replayRefreshMs,
          )
        }
      }
    }
    void refresh()
    return () => {
      controller.abort()
      globalThis.clearTimeout(timer)
    }
  }, [
    client,
    getOvernights,
    hikeId,
    ongoing,
    replayStart,
    replayEnd,
    routeRevision,
    hasOperationalReplay,
    commandRevision,
    historicalSpeed,
    historicalPaused,
    trackingEnded,
  ])

  const shown = (ongoing || replay) && progress?.revision === routeRevision ? progress : undefined
  const lastFix = shown?.latest_recorded_at
  const lastFixTime = lastFix ? Date.parse(lastFix) : undefined
  useEffect(() => {
    if (
      !ongoing ||
      hasOperationalReplay ||
      replayStart !== undefined ||
      lastFixTime === undefined
    ) {
      return
    }
    const recordedAt = lastFixTime
    let timer: ReturnType<typeof setTimeout>
    function scheduleTick(now: number) {
      const elapsed = now - recordedAt
      const nextMinute = elapsed < 0 ? minuteMs - elapsed : minuteMs - (elapsed % minuteMs)
      timer = globalThis.setTimeout(() => {
        const time = Date.now()
        setEffectiveTime(time)
        scheduleTick(time)
      }, nextMinute)
    }
    scheduleTick(Date.now())
    return () => {
      globalThis.clearTimeout(timer)
    }
  }, [lastFixTime, ongoing, replayStart, hasOperationalReplay])

  const sending = isSendingLive(shown, effectiveTime)
  const publishActivity = usePublishHikeActivity()
  const replaying = replay !== undefined
  const displayedRoute = useMemo(
    () => (replaying && route?.stop ? { ...route, stop: null } : route),
    [replaying, route],
  )
  const completedHike = route?.hike_status ? route.hike_status === 'completed' : hikeCompleted
  const abortedHike = route?.hike_status ? route.hike_status === 'aborted' : aborted
  const showActivity = (Boolean(ongoing) && !trackingEnded) || replaying

  useEffect(() => {
    if (showActivity && hikeSlug) {
      publishActivity?.({ slug: hikeSlug, sending, replay: replaying || hasOperationalReplay })
    }
  }, [hikeSlug, publishActivity, replaying, sending, showActivity, hasOperationalReplay])

  useEffect(() => {
    return () => {
      publishActivity?.()
    }
  }, [hikeSlug, publishActivity])

  function toggleHistorical() {
    if (!availableReplay) {
      return
    }
    clockAnchor.current = null
    setHistoricalSpeed(defaultReplaySpeed)
    setHistoricalPaused(false)
    setHistoricalEnded(false)
    setReplayEnabled(!replayEnabled)
    setProgress(replayEnabled ? undefined : availableReplay.progress)
    setReplayStays(availableReplay.overnight_stays)
    setEffectiveTime(replayEnabled ? undefined : Date.parse(availableReplay.start))
  }

  function changeHistorical(action: ReplayAction) {
    if (!clockAnchor.current || replayEnd === undefined) {
      return
    }
    const real = performance.now()
    const at = replayTime(clockAnchor.current, replayEnd, real)
    const paused = action === 'pause' || (action !== 'resume' && historicalPaused)
    const speed =
      action === 'slower' || action === 'faster'
        ? replaySpeed(historicalSpeed, action)
        : historicalSpeed
    clockAnchor.current = { at, speed, anchored: paused ? null : real }
    setHistoricalSpeed(speed)
    setHistoricalPaused(paused)
    setEffectiveTime(at)
  }

  async function changeOperational(action: ReplayAction) {
    if (commandPending) {
      return
    }
    setCommandPending(true)
    setCommandError('')
    try {
      const response = await fetch(`/api/admin/backend/${replayPath(hikeId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!response.ok) {
        setCommandError(response.status === 401 ? t('replay.signIn') : t('replay.error'))
      } else {
        const playback = (await response.json()) as ReplayState
        setSession(playback)
        setEffectiveTime(Date.parse(playback.time))
      }
    } catch {
      setCommandError(t('replay.error'))
    } finally {
      setCommandPending(false)
      setCommandRevision((value) => value + 1)
    }
  }

  const controls = session ? (
    <ReplayControls
      operational
      enabled
      speed={session.speed}
      status={session.status}
      time={Date.parse(session.time)}
      timeZone={timeZone}
      pending={commandPending}
      error={commandError}
      onAction={(action) => void changeOperational(action)}
    />
  ) : (
    availableReplay && (
      <ReplayControls
        enabled={replayEnabled}
        speed={historicalSpeed}
        status={historicalEnded ? 'exhausted' : historicalPaused ? 'paused' : 'running'}
        time={effectiveTime}
        timeZone={timeZone}
        onAction={changeHistorical}
        onToggle={toggleHistorical}
      />
    )
  )

  if (!displayedRoute) {
    return (
      <section id="map" aria-label={t('title')}>
        {controls}
        <MapUnavailable hasMapShareCard={hasMapShareCard} />
      </section>
    )
  }

  const completed = shown?.completed ?? 0
  const finished = shown?.remaining === 0 && displayedRoute.total > 0
  const percentage = finished ? 100 : Math.min(99, Math.round(shown?.percentage ?? 0))
  const firstFixTime = shown?.first_recorded_at
  const elapsedMilliseconds =
    firstFixTime && effectiveTime !== undefined
      ? Math.max(0, effectiveTime - Date.parse(firstFixTime))
      : undefined
  const elapsedHours =
    elapsedMilliseconds === undefined ? undefined : elapsedMilliseconds / (60 * minuteMs)
  const elapsedTime =
    elapsedMilliseconds === undefined
      ? undefined
      : formatElapsedHikeTime(t, Math.floor(elapsedMilliseconds / minuteMs))

  const metersPerHour =
    shown?.average_metres_per_day != null && elapsedHours !== undefined && elapsedHours > 0
      ? completed / elapsedHours
      : undefined
  const walkingPace = shown?.walking_metres_per_hour
  let estimate: { value: string; unit: 'walking' | 'days' } | undefined
  if (shown && metersPerHour !== undefined && metersPerHour > 0 && !finished) {
    const daysLeft = shown.remaining / metersPerHour / 24
    const withinFinalDay = daysLeft < 1
    if (withinFinalDay && walkingPace != null && walkingPace > 0) {
      const walkingMinutes = (shown.remaining / walkingPace) * 60
      const minutesWithPauses = walkingMinutes * 1.25
      const roundedMinutes = Math.max(15, Math.round(minutesWithPauses / 15) * 15)
      const hours = Math.floor(roundedMinutes / 60)
      const minutes = roundedMinutes % 60
      const value =
        hours > 0 && minutes > 0
          ? t('estimatedHikeHoursAndMinutes', { hours, minutes })
          : hours > 0
            ? t('estimatedHikeHours', { hours })
            : t('estimatedHikeMinutes', { minutes })
      estimate = { value, unit: 'walking' }
    } else {
      estimate = {
        value: t('estimatedHikeDays', { days: Math.max(1, Math.round(daysLeft)) }),
        unit: 'days',
      }
    }
  }

  return (
    <section id="map" aria-label={t('title')} className="min-w-0 scroll-mt-(--header-height)">
      {shown?.status === 'conflict' ? (
        <p role="status" className="p-3">
          {t('status.conflict')}
        </p>
      ) : (
        <RouteMap
          draft={draft}
          route={displayedRoute}
          progress={shown}
          trackingStages={showActivity}
          replayControl={controls}
          overnightStays={replay ? replayStays : liveStays}
          timeZone={timeZone}
          startsAt={startsAt ?? replay?.start}
          effectiveTime={effectiveTime}
          stalePosition={!sending}
          completed={completedHike && !replaying}
          aborted={abortedHike && !replaying}
          areaName={areaName}
          hikeId={hikeId}
          hasMapShareCard={hasMapShareCard}
          overlayExpanded={statsOpen}
          overlay={
            showActivity && (
              <HikeProgressPanel
                expanded={statsOpen}
                onToggle={() => {
                  setStatsPreference(!statsOpen)
                }}
                progress={shown}
                total={displayedRoute.total}
                percentage={percentage}
                elapsedTime={elapsedTime}
                estimate={estimate}
                now={effectiveTime}
                sending={sending}
              />
            )
          }
        />
      )}
    </section>
  )
}
