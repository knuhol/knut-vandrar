import type { FromSchema, NormalizeOAS } from 'fets'
import { adminDateTimeFormatter } from './dateTime'
import messages from './messages/en.json'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']

export type MapShareSettingsRead = FromSchema<Schemas['MapShareConfigurationRead']>
export type MapShareOperations = FromSchema<Schemas['MapShareOperations']>
export type MapShareConnection = FromSchema<Schemas['MapShareConnection']>
export type DiscoveryState = MapShareOperations['discovery']

export const MAPSHARE_PATH = 'settings/mapshare'

const labels = messages.garmin
const dateTime = adminDateTimeFormatter({ seconds: true })
const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const minutes = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })

// Keep the server clock even when the device is ahead or behind. Only measure elapsed time locally.
export function pollingTime(asOf: string, readAt: number, now: number) {
  return Date.parse(asOf) + Math.max(0, now - readAt)
}

export function pollingInterval(seconds: number) {
  return `${minutes.format(seconds / 60)} ${labels.minuteUnit}`
}

export function relativeAge(seconds: number) {
  const age = Math.max(0, Math.floor(seconds))
  if (age >= 86_400) {
    return relativeTime.format(-Math.floor(age / 86_400), 'day')
  }
  if (age >= 3600) {
    return relativeTime.format(-Math.floor(age / 3600), 'hour')
  }

  return age >= 60
    ? relativeTime.format(-Math.floor(age / 60), 'minute')
    : relativeTime.format(-age, 'second')
}

export function pollingDetails(polling: MapShareOperations['polling']) {
  const rows: { label: string; value: string }[] = []
  if (polling.mode === 'idle') {
    return rows
  }
  if (polling.outcome) {
    rows.push({ label: labels.lastResult, value: labels.pollResults[polling.outcome] })
  }
  if (polling.covered_until) {
    rows.push({
      label: labels.coveredUntil,
      value: dateTime.format(Date.parse(polling.covered_until)),
    })
  }
  if (polling.next_attempt_at) {
    rows.push({
      label: polling.health === 'failed' ? labels.retryDue : labels.nextPoll,
      value: dateTime.format(Date.parse(polling.next_attempt_at)),
    })
  }

  return rows
}

export function pollNotice(health: MapShareOperations['polling_health'], error?: string | null) {
  switch (health) {
    case 'failed':
      return error || labels.pollFailed
    case 'stale':
      return labels.pollStale
    case 'unavailable':
      return labels.pollUnavailable
    case 'waiting':
      return labels.pollWaiting
    case 'healthy':
    case 'idle':
      return undefined
  }
}
