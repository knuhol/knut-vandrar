'use client'

import { useEffect, useTransition, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { hasLocale } from 'next-intl'

import {
  ActivityContext,
  PublishActivityContext,
  isSendingLive,
  LIVE_REFRESH_MS,
  type HikeActivity,
} from './HikeActivity'

import { retainNote, clearRetainedNote } from '@/navigation/fieldNote'
import { trackingClient, type OngoingHike } from '@/api/tracking'
import { publicConfig } from '@/config/public'
import { REPLAY_REFRESH_MS } from '@/hiking/replay'
import { routing, type Locale } from '@/i18n/routing'

const publicClient = trackingClient(publicConfig.apiBaseUrl)
const adminClient = trackingClient(publicConfig.apiBaseUrl, true)

export function HikeActivityProvider({
  locale,
  initialHike,
  adminPreview = false,
  children,
}: {
  locale: Locale
  initialHike: OngoingHike | null
  adminPreview?: boolean
  children: ReactNode
}) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  useEffect(() => {
    if (!refreshing) {
      clearRetainedNote()
    }
  }, [refreshing])
  const client = adminPreview ? adminClient : publicClient
  const [hike, setHike] = useState(initialHike)
  const lastOngoing = useRef(initialHike)
  const [sendingHikeId, setSendingHikeId] = useState<string>()
  const [mapActivity, setMapActivity] = useState<HikeActivity>()
  const mapControlsStatus = Boolean(
    mapActivity && !mapActivity.replay && mapActivity.slug === hike?.slug,
  )

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>

    async function refresh() {
      let delay = LIVE_REFRESH_MS
      try {
        const response = await client['/api/hikes/ongoing'].get({
          query: { locale },
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error('Ongoing hike request failed')
        }
        const current = await response.json()
        controller.signal.throwIfAborted()
        setHike(current)
        if (
          lastOngoing.current?.id !== current?.id ||
          lastOngoing.current?.slug !== current?.slug
        ) {
          // Both public collections render the authoritative announcement on the server.
          lastOngoing.current = current
          retainNote()
          startRefresh(() => {
            router.refresh()
          })
        }
        if (!current) {
          setSendingHikeId(undefined)
          return
        }
        if (mapControlsStatus) {
          return
        }
        const result = await client['/api/hikes/{hike_id}/tracking-progress'].get({
          params: { hike_id: current.id },
          query: { locale },
          signal: controller.signal,
        })
        const progress = result.ok ? await result.json() : undefined
        controller.signal.throwIfAborted()
        if (progress?.operational_replay && progress.operational_replay.status !== 'exhausted') {
          delay = REPLAY_REFRESH_MS
        }
        setSendingHikeId(isSendingLive(progress, Date.now()) ? current.id : undefined)
      } catch {
        if (!controller.signal.aborted) {
          setSendingHikeId(undefined)
        }
      } finally {
        if (!controller.signal.aborted) {
          timer = globalThis.setTimeout(() => void refresh(), delay)
        }
      }
    }

    void refresh()

    return () => {
      controller.abort()
      globalThis.clearTimeout(timer)
    }
  }, [client, locale, mapControlsStatus, router])

  let activity
  if (mapActivity && !mapActivity.replay && mapActivity.slug === hike?.slug) {
    activity = { ...mapActivity, awaitingDeparture: hike.awaiting_departure }
  } else if (hike) {
    activity = {
      slug: hike.slug,
      locale: hasLocale(routing.locales, hike.locale) ? hike.locale : locale,
      sending: sendingHikeId === hike.id,
      awaitingDeparture: hike.awaiting_departure,
    }
  }

  return (
    <PublishActivityContext.Provider value={setMapActivity}>
      <ActivityContext.Provider value={activity}>{children}</ActivityContext.Provider>
    </PublishActivityContext.Provider>
  )
}
