'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'

import styles from './DynamicHikeMap.module.scss'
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
  locale = 'en',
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
  trackingUnavailable = false,
}: {
  draft?: boolean
  hikeId: string
  hikeSlug?: string
  locale?: string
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
  trackingUnavailable?: boolean
}) {
  const privateMap = draft || operational
  const client = privateMap ? draftClient : publicClient
  const getOvernights = privateMap ? getDraftOvernights : getPublicOvernights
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
          const query = new URLSearchParams({ at: new Date(clock).toISOString(), locale })
          const response = await fetch(
            `/api/hikes/${encodeURIComponent(hikeId)}/replay?${query.toString()}`,
            { signal: controller.signal, cache: 'no-store' },
          )
          if (!response.ok) {
            throw new Error('Tracking request failed')
          }
          const result = (await response.json()) as TrackingReplay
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
        const options = { params, query: { locale }, signal: controller.signal }
        const staysRequest = getOvernights(hikeId, controller.signal, locale).catch(() => undefined)
        const sessionRequest = hasOperationalReplay
          ? fetch(
              `/api/admin/backend/hikes/${encodeURIComponent(hikeId)}/operational-replay?${new URLSearchParams({ locale })}`,
              {
                signal: controller.signal,
                cache: 'no-store',
              },
            ).catch(() => undefined)
          : undefined
        const result = await client['/api/hikes/{hike_id}/tracking-progress'].get(options)
        const status = await sessionRequest
        const currentSession = status?.ok ? ((await status.json()) as ReplayState) : undefined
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
          // An active replay can retry unavailable geometry on its next refresh.
          return
        }
        if (result.status === 404) {
          const finalMap = await client['/api/hikes/{hike_id}/planned-map'].get(options)
          if (finalMap.status === 200) {
            const replacement = await finalMap.json()
            controller.signal.throwIfAborted()
            setRoute(replacement)
          } else if (finalMap.status === 204 || finalMap.status === 404) {
            setRoute(undefined)
          } else {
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
        if (!update.revision) {
          setRoute(undefined)
        } else if (update.revision !== routeRevision) {
          const response = await client['/api/hikes/{hike_id}/planned-map'].get(options)
          if (response.status === 204) {
            controller.signal.throwIfAborted()
            setRoute(undefined)
            setProgress(undefined)
            return
          }
          if (response.status !== 200) {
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
    locale,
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

  const sending = (!session || session.status === 'running') && isSendingLive(shown, effectiveTime)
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
      publishActivity?.({ slug: hikeSlug, sending, replay: replaying })
    }
  }, [hikeSlug, publishActivity, replaying, sending, showActivity])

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
        <MapUnavailable
          trackingUnavailable={trackingUnavailable || progress?.status === 'unavailable'}
        />
      </section>
    )
  }

  const finished = shown?.remaining === 0 && displayedRoute.total > 0
  const percentage = finished ? 100 : Math.min(99, Math.round(shown?.percentage ?? 0))

  return (
    <section id="map" aria-label={t('title')} className={`${styles.section} section-anchor-flush`}>
      {shown?.status === 'conflict' ? (
        <p role="status" className={styles.message}>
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
          startsAt={startsAt}
          effectiveTime={effectiveTime}
          stalePosition={!sending}
          completed={completedHike && !replaying}
          aborted={abortedHike && !replaying}
          areaName={areaName}
          hikeId={hikeId}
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
