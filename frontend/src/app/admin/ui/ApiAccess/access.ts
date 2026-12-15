import { api } from '@/admin/client'
import type { Json } from '@/admin/resources'

export const grantKeys = ['read_hikes', 'write_draft_hikes', 'write_published_hikes'] as const
export type Grant = (typeof grantKeys)[number]
export type Credential = {
  issuer: string
  id: string
  name: string
  permissions: Grant[]
  created_at: string
  expires_at: string | null
  revoked_at: string | null
  last_used_at: string | null
}
export type EventRow = {
  id: string
  occurred_at: string
  credential_id: string | null
  credential_name: string | null
  hike_id: string | null
  hike_name: string | null
  item_id: string | null
  operation: string
  operation_id: string | null
  outcome: 'successful' | 'failed' | 'denied'
  reason: string | null
  environment: string
  locales: string | null
  field: string | null
}

export function accessRequest<T>(path: string, method = 'GET', body?: Json, signal?: AbortSignal) {
  return api('admin/api-access/' + path, method, body, signal) as Promise<T>
}

export function localBoundary(date: string, nextDay = false) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day + Number(nextDay)).toISOString()
}

export function stamp(instant: string) {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(instant))
}

export function changeGrant(current: Grant[], grant: Grant, checked: boolean): Grant[] {
  const selected = new Set(current)
  if (checked) {
    selected.add(grant)
  } else {
    selected.delete(grant)
  }
  if (selected.has('write_draft_hikes') || selected.has('write_published_hikes')) {
    selected.add('read_hikes')
  }

  return grantKeys.filter((key) => selected.has(key))
}
