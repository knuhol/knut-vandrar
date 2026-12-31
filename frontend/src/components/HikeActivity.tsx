'use client'

import { createContext, useContext } from 'react'

import type { TrackingProgress } from '@/api/tracking'
import type { Locale } from '@/i18n/routing'

export const LIVE_REFRESH_MS = 30_000
export const freshFixWindowMs = 30 * 60 * 1000

export type HikeActivity = {
  slug: string
  locale?: Locale
  sending: boolean
  awaitingDeparture?: boolean
  replay?: boolean
}
export const ActivityContext = createContext<HikeActivity | undefined>(undefined)
export const PublishActivityContext = createContext<
  ((activity?: HikeActivity) => void) | undefined
>(undefined)

export function isSendingLive(progress: TrackingProgress | undefined, now: number | undefined) {
  const recorded = progress?.latest_recorded_at
  const replay = progress?.operational_replay
  const effectiveTime = replay ? Date.parse(replay.time) : now

  return (
    progress?.status === 'active' &&
    (!replay || replay.status === 'running') &&
    Boolean(progress.position) &&
    recorded != null &&
    effectiveTime !== undefined &&
    effectiveTime - Date.parse(recorded) < freshFixWindowMs
  )
}

export function useHikeActivity() {
  return useContext(ActivityContext)
}

export function usePublishHikeActivity() {
  return useContext(PublishActivityContext)
}
