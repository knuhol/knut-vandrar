import {
  IconFountain,
  IconBuildingStore,
  IconRipple,
  IconDirections,
  IconSignRight,
  IconCompass,
} from '@tabler/icons-react'
import type { Destination } from '@/api/locations'
import { fallbackCoverFor, imageUrl } from '@/api/images'

export const waterIcons = { tap: IconFountain, natural: IconRipple, shop: IconBuildingStore }
export const water = ['tap', 'natural', 'shop'] as const
export const nights = [
  'tent',
  'shelter',
  'wilderness_hut',
  'rental_wilderness_hut',
  'mountain_hut',
  'other_paid_accommodation',
] as const
export const markings = {
  waymarked: IconDirections,
  partly_waymarked: IconSignRight,
  unmarked: IconCompass,
}
export type CardData = {
  flags: string[]
  location: Pick<
    Destination['location'],
    | 'id'
    | 'name'
    | 'kind'
    | 'published'
    | 'hiking_months'
    | 'country_codes'
    | 'water_sources'
    | 'water_sources_status'
    | 'overnight_options'
    | 'overnight_options_status'
    | 'ratings'
  >
} & Pick<Destination, 'terrain' | 'waymarking' | 'cover_id' | 'cover_url'>

export function locationCover(
  item: CardData,
  variant: 'thumbnail' | 'card' | 'desktop' | 'mobile' | 'wide',
) {
  if (!item.cover_id) {
    return item.location.published ? fallbackCoverFor(item.terrain === 'mountain')[variant] : null
  }
  const url = new URL(item.cover_url, 'http://internal')
  url.searchParams.set('variant', variant)

  return imageUrl(url.href, !item.location.published)
}

export function monthName(locale: string, month: number, format: 'short' | 'long' = 'long') {
  return new Intl.DateTimeFormat(locale, { month: format, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, month - 1, 1)),
  )
}

export function monthRange(locale: string, months: number[]) {
  const sorted = months.toSorted((a, b) => a - b)
  const ranges: string[] = []
  for (let index = 0; index < sorted.length; index++) {
    const start = sorted[index]
    while (sorted[index + 1] === sorted[index] + 1) {
      index++
    }
    ranges.push(
      monthName(locale, start) +
        (start === sorted[index] ? '' : `–${monthName(locale, sorted[index])}`),
    )
  }

  return ranges.join(', ')
}
