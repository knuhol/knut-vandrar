import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

const labels = messages.field

export const garminHref = adminHref('garmin-inreach')

export function fill(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match))
}

export function minutesSince(timestamp: string, now: number) {
  return Math.max(0, Math.floor((now - Date.parse(timestamp)) / 60_000))
}

export function fieldDuration(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  if (hours >= 24) {
    return fill(labels.daysHours, { days: Math.floor(hours / 24), hours: hours % 24 })
  }
  if (hours) {
    return remainder
      ? fill(labels.hoursMinutes, { hours, minutes: remainder })
      : fill(labels.hours, { hours })
  }
  return fill(labels.minutes, { minutes })
}

export function fieldDate(timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
