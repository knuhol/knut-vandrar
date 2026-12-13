import { createTranslator } from 'next-intl'

import { hikeLocalTime } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import type { OngoingFieldHike } from '@/admin/field'
import { hikeProgressStatistics } from '@/hiking/stats'
import { englishHikingStatistics } from '@/hiking/statisticsMessages'

const labels = messages.field
const relativeDate = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' })
const statisticsText = createTranslator({ locale: 'en', messages: englishHikingStatistics })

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

export function relativeNightDate(arrival: string, now: number, timeZone: string) {
  const arrivalDay = hikeLocalTime(arrival, timeZone).slice(0, 10)
  const today = hikeLocalTime(new Date(now).toISOString(), timeZone).slice(0, 10)
  // Date-only ISO strings are UTC midnights, so local calendar days stay uniform across DST.
  const days = (Date.parse(arrivalDay) - Date.parse(today)) / 86_400_000
  const label = relativeDate.format(days, 'day')

  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function fieldHikingStatistics(progress: OngoingFieldHike['hiking_progress'], now: number) {
  return hikeProgressStatistics(
    progress,
    now,
    progress?.remaining === 0,
    statisticsText,
    (value, options) => new Intl.NumberFormat('en', options).format(value),
  )
}
