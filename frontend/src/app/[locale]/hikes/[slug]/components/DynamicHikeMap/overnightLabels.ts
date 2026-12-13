import type { OvernightStay } from '@/api/tracking'

type LabelStay = Pick<OvernightStay, 'overnight_dates' | 'provisional_date'>

const DAY_MS = 86_400_000
type NightRange = [first: number, last: number]

function consecutiveRanges(numbers: number[]): NightRange[] {
  const ranges: NightRange[] = []
  const orderedNights = [...new Set(numbers)].sort((a, b) => a - b)

  for (const number of orderedNights) {
    const previous = ranges.at(-1)
    if (previous && number === previous[1] + 1) {
      previous[1] = number
    } else {
      ranges.push([number, number])
    }
  }

  return ranges
}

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
): NightRange[][] {
  const firstDay = startsAt ? localDay(startsAt, timeZone) : Infinity

  return stays.map((stay) => {
    const nights: number[] = []

    for (const day of overnightDays(stay)) {
      const night = (day - firstDay) / DAY_MS + 1
      if (Number.isInteger(night) && night >= 1) {
        nights.push(night)
      }
    }

    return consecutiveRanges(nights)
  })
}

export function overnightLabel(
  ranges: NightRange[],
  locale: string,
  formatRange: (first: number, last: number) => string,
  formatList: (numbers: string) => string,
): string {
  if (ranges.length === 0) {
    return ''
  }
  if (ranges.length === 1) {
    return formatRange(...ranges[0])
  }
  const number = new Intl.NumberFormat(locale)
  const numbers = ranges.map(([start, end]) =>
    start === end ? number.format(start) : `${number.format(start)}–${number.format(end)}`,
  )

  return formatList(new Intl.ListFormat(locale).format(numbers))
}

export function overnightDateLabel(dates: string[], locale: string): string {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  const days = dates.map((day) => Date.parse(day) / DAY_MS)
  const ranges = consecutiveRanges(days)
  const labels = ranges.map(([first, last]) => date.formatRange(first * DAY_MS, last * DAY_MS))

  return new Intl.ListFormat(locale).format(labels)
}
