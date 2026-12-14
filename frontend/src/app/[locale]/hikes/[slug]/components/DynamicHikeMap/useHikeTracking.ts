import { useEffect, useMemo, useReducer } from 'react'

import {
  refreshHistorical,
  refreshLive,
  type PublishTracking,
  type TrackingSnapshot,
} from './trackingRefresh'
import { useHistoricalReplay, useOperationalReplay } from './useReplay'
import type { OvernightStay, PlannedMap, TrackingReplay } from '@/api/tracking'
import { isSendingLive, LIVE_REFRESH_MS, usePublishHikeActivity } from '@/components/HikeActivity'
import { REPLAY_REFRESH_MS, replayTime, type ReplayState } from '@/hiking/replay'

const MINUTE_MS = 60_000

export interface TrackingOptions {
  hikeId: string
  hikeSlug?: string
  draft?: boolean
  locale?: string
  route?: PlannedMap
  ongoing?: boolean
  overnightStays: OvernightStay[]
  replay?: TrackingReplay
  operational?: ReplayState
}

type HistoryPlayback = ReturnType<typeof useHistoricalReplay>

/** Only publish a fix for the displayed revision. Replay hides a later stop on the same route. */
export function useHikeTracking(options: TrackingOptions) {
  const { hikeSlug, hikeId, ongoing, replay, operational, overnightStays } = options
  const [snapshot, publish] = useReducer(mergeSnapshot, options, initialSnapshot)
  const { route, progress, session, effectiveTime, trackingEnded } = snapshot
  const history = useHistoricalReplay(
    replay,
    Boolean(replay) && overnightStays.length === 0,
    publish,
  )
  const commands = useOperationalReplay(hikeId, publish)
  const replaying = history.enabled && replay !== undefined
  const showActivity = (Boolean(ongoing) && !trackingEnded) || replaying
  const matchesRoute = progress?.revision === route?.revision
  const showProgress = (ongoing || replaying) && matchesRoute
  const shown = showProgress ? progress : undefined

  const activeSession = !session || session.status === 'running'
  const sending = activeSession && isSendingLive(shown, effectiveTime)
  const liveClock = ongoing && !operational && !replaying

  useTrackingPoll(options, snapshot, history, commands.revision, publish)
  useFixAge(liveClock ? shown?.latest_recorded_at : undefined, publish)
  useActivityPublication(hikeSlug, showActivity, sending, replaying)

  const displayedRoute = useMemo(() => {
    if (replaying && route?.stop) {
      return { ...route, stop: null }
    }

    return route
  }, [replaying, route])

  return {
    route: displayedRoute,
    progress: shown,
    unavailable: progress?.status === 'unavailable',
    stays: replaying ? snapshot.replayStays : snapshot.liveStays,
    showActivity,
    sending,
    effectiveTime,
    replaying,
    session,
    commands,
    history,
    historicalEnded: snapshot.historicalEnded,
  }
}

function initialSnapshot({
  route,
  replay,
  operational,
  overnightStays,
}: TrackingOptions): TrackingSnapshot {
  const historical = overnightStays.length === 0 ? replay : undefined
  const start = historical ? Date.parse(historical.start) : undefined

  return {
    route,
    session: operational,
    progress: historical?.progress,
    liveStays: overnightStays,
    replayStays: [],
    effectiveTime: operational ? Date.parse(operational.time) : start,
    historicalEnded: false,
    trackingEnded: false,
  }
}

// Omission retains the last good value. An explicit undefined clears it.
function mergeSnapshot(previous: TrackingSnapshot, changes: Partial<TrackingSnapshot>) {
  return { ...previous, ...changes }
}

/** One request cycle at a time. A clock change or new route cancels the previous cycle. */
function useTrackingPoll(
  options: TrackingOptions,
  snapshot: TrackingSnapshot,
  history: HistoryPlayback,
  commandRevision: number,
  publish: PublishTracking,
) {
  const { hikeId, locale = 'en', ongoing } = options
  const operational = Boolean(options.operational)
  const privateMap = Boolean(options.draft || operational)
  const { startMs, endMs, anchor, speed, paused } = history
  const { trackingEnded } = snapshot
  const routeRevision = snapshot.route?.revision

  useEffect(() => {
    if ((!ongoing || trackingEnded) && startMs === undefined) {
      return
    }

    const controller = new AbortController()
    const request = { hikeId, locale, signal: controller.signal }
    let timer: ReturnType<typeof setTimeout>

    async function refresh() {
      const clock = startMs === undefined ? null : anchor.current
      const historical = clock !== null && endMs !== undefined
      let finished = false

      try {
        if (historical) {
          const timeMs = replayTime(clock, endMs, performance.now())
          finished = await refreshHistorical(request, timeMs, endMs, publish)
        } else {
          await refreshLive({ ...request, privateMap, operational, routeRevision }, publish)
        }
      } catch {
        // Keep the last good fix until the next ordinary poll.
      }

      if (controller.signal.aborted || finished || (historical && paused)) {
        return
      }

      const delayMs = historical || operational ? REPLAY_REFRESH_MS : LIVE_REFRESH_MS
      timer = globalThis.setTimeout(() => void refresh(), delayMs)
    }

    void refresh()

    return () => {
      controller.abort()
      globalThis.clearTimeout(timer)
    }
  }, [
    hikeId,
    locale,
    ongoing,
    trackingEnded,
    routeRevision,
    privateMap,
    operational,
    startMs,
    endMs,
    anchor,
    speed,
    paused,
    commandRevision,
    publish,
  ])
}

function useFixAge(lastFix: string | null | undefined, publish: PublishTracking) {
  const lastFixTime = lastFix ? Date.parse(lastFix) : undefined

  useEffect(() => {
    if (lastFixTime === undefined) {
      return
    }

    const recordedAt = lastFixTime
    let timer: ReturnType<typeof setTimeout>
    function scheduleTick(now: number) {
      const elapsed = now - recordedAt
      const intoMinute = elapsed < 0 ? elapsed : elapsed % MINUTE_MS
      const nextMinute = MINUTE_MS - intoMinute

      timer = globalThis.setTimeout(() => {
        const time = Date.now()
        publish({ effectiveTime: time })
        scheduleTick(time)
      }, nextMinute)
    }
    scheduleTick(Date.now())

    return () => {
      globalThis.clearTimeout(timer)
    }
  }, [lastFixTime, publish])
}

function useActivityPublication(
  hikeSlug: string | undefined,
  showActivity: boolean,
  sending: boolean,
  replaying: boolean,
) {
  const publishActivity = usePublishHikeActivity()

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
}
