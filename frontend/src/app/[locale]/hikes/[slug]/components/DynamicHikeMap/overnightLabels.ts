import type { OvernightStay } from '@/api/tracking'

type LabelStay = Pick<OvernightStay, 'name' | 'overnight_dates' | 'provisional_date'>

const dayMs = 86_400_000
const inlineLabelLimit = 22

function overnightDays(stay: LabelStay): number[] {
  const dates = stay.provisional_date
    ? [...stay.overnight_dates, stay.provisional_date]
    : stay.overnight_dates
  return dates.map((date) => Date.parse(date))
}

function localDay(timestamp: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date(timestamp))
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]))
  return Date.UTC(values.year, values.month - 1, values.day)
}

export function overnightNightRanges(
  stays: LabelStay[],
  startsAt: string | undefined,
  timeZone: string,
): ([first: number, last: number] | undefined)[] {
  const daysByStay = stays.map((stay) => overnightDays(stay))
  const firstDay = daysByStay.reduce(
    (earliest, days) => Math.min(earliest, ...days),
    startsAt ? localDay(startsAt, timeZone) : Infinity,
  )
  return daysByStay.map((days) =>
    days.length === 0
      ? undefined
      : [(Math.min(...days) - firstDay) / dayMs + 1, (Math.max(...days) - firstDay) / dayMs + 1],
  )
}

export function overnightLabels(
  stays: LabelStay[],
  ranges: ReturnType<typeof overnightNightRanges>,
  formatNights: (first: number, last: number) => string,
): string[] {
  return stays.map((stay, index) => {
    const name = stay.name?.trim() || ''
    const range = ranges[index]
    if (!range) {
      return name
    }
    const nights = formatNights(...range)
    if (!name) {
      return nights
    }
    return nights.length + name.length + 3 <= inlineLabelLimit
      ? `${nights} · ${name}`
      : `${nights}\n${name}`
  })
}
