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
export type CardData = Pick<
  Destination,
  'location' | 'terrain' | 'waymarking' | 'cover_id' | 'cover_url'
>

export function cardData({
  location,
  terrain,
  waymarking,
  cover_id,
  cover_url,
}: Destination): CardData {
  return { location, terrain, waymarking, cover_id, cover_url }
}
export function locationCover(
  item: CardData,
  variant: 'thumbnail' | 'card' | 'desktop' | 'mobile' | 'wide',
) {
  if (!item.cover_id)
    return item.location.published ? fallbackCoverFor(item.terrain === 'mountain')[variant] : null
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
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]
    while (sorted[i + 1] === sorted[i] + 1) i++
    ranges.push(
      monthName(locale, start) + (start === sorted[i] ? '' : `–${monthName(locale, sorted[i])}`),
    )
  }
  return ranges.join(', ')
}
