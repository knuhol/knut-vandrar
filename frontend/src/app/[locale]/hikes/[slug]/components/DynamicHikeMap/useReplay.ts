import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

import type { PublishTracking } from './trackingRefresh'
import type { TrackingReplay } from '@/api/tracking'
import {
  DEFAULT_REPLAY_SPEED,
  replayPath,
  replaySpeed,
  replayTime,
  type ReplayAction,
  type ReplayState,
} from '@/hiking/replay'

type ClockAnchor = Parameters<typeof replayTime>[0]

/** Re-anchor to the current simulated time before changing speed or pause state. */
export function useHistoricalReplay(
  availableReplay: TrackingReplay | undefined,
  initiallyEnabled: boolean,
  publish: PublishTracking,
) {
  const [enabled, setEnabled] = useState(initiallyEnabled)
  const [speed, setSpeed] = useState<number>(DEFAULT_REPLAY_SPEED)
  const [paused, setPaused] = useState(false)
  const anchor = useRef<ClockAnchor | null>(null)
  const replay = enabled ? availableReplay : undefined
  const startMs = replay ? Date.parse(replay.start) : undefined
  const endMs = replay ? Date.parse(replay.end) : undefined

  useEffect(() => {
    if (startMs !== undefined && anchor.current === null) {
      anchor.current = { at: startMs, anchored: performance.now(), speed: DEFAULT_REPLAY_SPEED }
    }
  }, [startMs])

  function toggle() {
    if (!availableReplay) {
      return
    }

    anchor.current = null
    setSpeed(DEFAULT_REPLAY_SPEED)
    setPaused(false)
    setEnabled(!enabled)
    publish({
      historicalEnded: false,
      progress: enabled ? undefined : availableReplay.progress,
      replayStays: availableReplay.overnight_stays,
      effectiveTime: enabled ? undefined : Date.parse(availableReplay.start),
    })
  }

  function change(action: ReplayAction) {
    if (!anchor.current || endMs === undefined) {
      return
    }

    const now = performance.now()
    const at = replayTime(anchor.current, endMs, now)

    let nextPaused = paused
    let nextSpeed = speed

    switch (action) {
      case 'pause':
        nextPaused = true
        break
      case 'resume':
        nextPaused = false
        break
      case 'slower':
      case 'faster':
        nextSpeed = replaySpeed(speed, action)
        break
    }

    anchor.current = { at, speed: nextSpeed, anchored: nextPaused ? null : now }
    setSpeed(nextSpeed)
    setPaused(nextPaused)
    publish({ effectiveTime: at })
  }

  return { enabled, startMs, endMs, anchor, speed, paused, toggle, change }
}

/** Even a failed command invalidates the last poll and requests fresh server state. */
export function useOperationalReplay(hikeId: string, publish: PublishTracking) {
  const t = useTranslations('Site.map')
  const [commandPending, setCommandPending] = useState(false)
  const [commandError, setCommandError] = useState('')
  const [commandRevision, setCommandRevision] = useState(0)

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
        publish({ session: playback, effectiveTime: Date.parse(playback.time) })
      }
    } catch {
      setCommandError(t('replay.error'))
    } finally {
      setCommandPending(false)
      setCommandRevision((value) => value + 1)
    }
  }

  return {
    pending: commandPending,
    error: commandError,
    revision: commandRevision,
    change: changeOperational,
  }
}
