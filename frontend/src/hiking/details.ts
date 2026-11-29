import type { Hike } from '@/api/hikes'

export const accommodationOrder = {
  tent: 0,
  shelter: 1,
  wildernessHut: 2,
  rentalWildernessHut: 3,
  mountainHut: 4,
  paidAccommodation: 5,
  unknown: 6,
} as const

export type AccommodationType = keyof typeof accommodationOrder
export type HikeDetails = {
  direction: NonNullable<Hike['direction']> | null
  scope: Hike['route_scope']
  isLoop: boolean | null
  namedRoute: { name: string; url: string | null } | null
  stages: { start: number; end: number } | null
  achievements: Hike['achievements']
  overnights: { type: AccommodationType; count: number }[]
}
export type TrailDetails = {
  hikingMonths: number[]
  waterSources: ('tap' | 'shop' | 'natural')[]
  overnightOptions: AccommodationType[]
  overnightRestrictions: ('campingRestrictions' | 'bookingRequired' | 'feesMayApply')[]
  seasonNote: string | null
  overnightNote: string | null
}
