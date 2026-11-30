'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'

import { RouteMap } from './RouteMap'
import { HikeProgressPanel } from './HikeProgressPanel'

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

import { isSendingLive, liveRefreshMs, usePublishHikeActivity } from '@/components/HikeActivity'

const publicClient = trackingClient(publicConfig.apiBaseUrl)
const draftClient = trackingClient(publicConfig.apiBaseUrl, true)
const getPublicOvernights = overnightsClient(publicConfig.apiBaseUrl)
const getDraftOvernights = overnightsClient(publicConfig.apiBaseUrl, true)
const minuteMs = 60_000
const replayRefreshMs = 1000
const replayMinutesPerSecond = 60
const replayTimeMultiplier = replayMinutesPerSecond * 60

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
  route: PlannedMap
  ongoing?: boolean
  overnightStays: OvernightStay[]
  timeZone: string
  startsAt?: string
  replay?: TrackingReplay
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
  const [effectiveTime, setEffectiveTime] = useState(replayStart)

  useEffect(() => {
    if ((!ongoing || trackingEnded) && replayStart === undefined) {
      return
    }
    const startedAt = performance.now()
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      const clock =
        replayStart === undefined || replayEnd === undefined
          ? undefined
          : Math.min(
              replayEnd,
              replayStart + (performance.now() - startedAt) * replayTimeMultiplier,
            )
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
          }
          return
        }
        const params = { hike_id: hikeId }
        const options = { params, signal: controller.signal }
        const staysRequest = getOvernights(hikeId, controller.signal).catch(() => undefined)
        const result = await client['/api/hikes/{hike_id}/tracking-progress'].get(options)
        const stays = await staysRequest
        controller.signal.throwIfAborted()
        if (stays) {
          setLiveStays(stays)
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
        if (update.revision !== route.revision) {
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
        setEffectiveTime(Date.now())
      } catch {
        // Preserve the last position and retry at the normal refresh interval.
      } finally {
        if (!controller.signal.aborted && !replayFinished) {
          timer = globalThis.setTimeout(
            () => void refresh(),
            clock === undefined ? liveRefreshMs : replayRefreshMs,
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
    route.revision,
    trackingEnded,
  ])

  const shown = (ongoing || replay) && progress?.revision === route.revision ? progress : undefined
  const lastFix = shown?.latest_recorded_at
  const lastFixTime = lastFix ? Date.parse(lastFix) : undefined
  useEffect(() => {
    if (!ongoing || replayStart !== undefined || lastFixTime === undefined) {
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
  }, [lastFixTime, ongoing, replayStart])

  const sending = isSendingLive(shown, effectiveTime)
  const publishActivity = usePublishHikeActivity()
  const replaying = replay !== undefined
  const displayedRoute = useMemo(
    () => (replaying && route.stop ? { ...route, stop: null } : route),
    [replaying, route],
  )
  const completedHike = route.hike_status ? route.hike_status === 'completed' : hikeCompleted
  const abortedHike = route.hike_status ? route.hike_status === 'aborted' : aborted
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

  const completed = shown?.completed ?? 0
  const finished = shown?.remaining === 0 && route.total > 0
  const percentage = finished ? 100 : Math.min(99, Math.round(shown?.percentage ?? 0))
  const firstFixTime = shown?.first_recorded_at
  const millisecondsPerMinute = 60 * 1000
  const elapsedMilliseconds =
    firstFixTime && effectiveTime !== undefined
      ? Math.max(0, effectiveTime - Date.parse(firstFixTime))
      : undefined
  const elapsedHours =
    elapsedMilliseconds === undefined
      ? undefined
      : elapsedMilliseconds / (60 * millisecondsPerMinute)
  let elapsedTime: string | undefined
  if (elapsedMilliseconds !== undefined) {
    const minutes = Math.floor(elapsedMilliseconds / millisecondsPerMinute)
    const hours = Math.floor(minutes / 60)
    if (hours < 1) {
      elapsedTime = t('elapsedHikeMinutes', { minutes })
    } else if (hours < 24) {
      elapsedTime = t('elapsedHikeHoursAndMinutes', { hours, minutes: minutes % 60 })
    } else {
      elapsedTime = t('elapsedHikeTime', { days: Math.floor(hours / 24), hours: hours % 24 })
    }
  }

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
          replayControl={
            availableReplay && {
              active: replayEnabled,
              onToggle: () => {
                setReplayEnabled(!replayEnabled)
                setProgress(replayEnabled ? undefined : availableReplay.progress)
                setReplayStays(availableReplay.overnight_stays)
                setEffectiveTime(replayEnabled ? undefined : Date.parse(availableReplay.start))
              },
            }
          }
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
                total={route.total}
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
