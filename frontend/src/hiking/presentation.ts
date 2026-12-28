import type { AccommodationType, HikeDetails, TrailDetails } from './details'
import type { Hike } from '@/api/hikes'

export type Location = NonNullable<Hike['location']>
export type TrailRatings = {
  facilities: number | null
  maintenance: number | null
  resupplies: number | null
  publicTransport: number | null
  difficulty: number | null
}
export type HikeEndpoints = {
  start: { latitude: number; longitude: number } | null
  end: { latitude: number; longitude: number } | null
}

export const waterSources = ['natural', 'tap', 'shop'] as const

function waterSourceRank(value: unknown) {
  const index = waterSources.findIndex((source) => source === value)
  return index === -1 ? waterSources.length : index
}

export function compareWaterSources(a: unknown, b: unknown) {
  return waterSourceRank(a) - waterSourceRank(b)
}

const accommodation = {
  tent: 'tent',
  shelter: 'shelter',
  wilderness_hut: 'wildernessHut',
  rental_wilderness_hut: 'rentalWildernessHut',
  mountain_hut: 'mountainHut',
  other_paid_accommodation: 'paidAccommodation',
} as const satisfies Record<
  NonNullable<Hike['overnights']>[number]['accommodation_type'],
  AccommodationType
>

export function accommodationType(kind: string): AccommodationType {
  // Public pages and map updates can still receive a cached pre-migration payload.
  if (kind === 'free_shelter_or_hut') {
    return 'shelter'
  }
  if (kind === 'paid_shelter_or_hut') {
    return 'rentalWildernessHut'
  }

  return Object.hasOwn(accommodation, kind)
    ? accommodation[kind as keyof typeof accommodation]
    : 'unknown'
}

const restrictions = {
  camping_restricted: 'campingRestrictions',
  advance_booking_required: 'bookingRequired',
  fees_apply: 'feesMayApply',
} as const

export function hikePresentation(hike: Hike): { endpoints: HikeEndpoints; details: HikeDetails } {
  const overnightCounts = new Map<AccommodationType, number>()
  for (const night of hike.overnights ?? []) {
    const type = accommodationType(night.accommodation_type)
    overnightCounts.set(type, (overnightCounts.get(type) ?? 0) + night.night_count)
  }

  return {
    endpoints: {
      start:
        hike.start_latitude != null && hike.start_longitude != null
          ? { latitude: hike.start_latitude, longitude: hike.start_longitude }
          : null,
      end:
        hike.end_latitude != null && hike.end_longitude != null
          ? { latitude: hike.end_latitude, longitude: hike.end_longitude }
          : null,
    },
    details: {
      tags: hike.tags ?? [],
      namedRoute:
        hike.named_route_name || hike.named_route_url
          ? { name: hike.named_route_name ?? null, url: hike.named_route_url ?? null }
          : null,
      stages:
        hike.first_stage_number != null && hike.last_stage_number != null
          ? { start: hike.first_stage_number, end: hike.last_stage_number }
          : null,
      achievements: hike.achievements,
      overnights: Array.from(overnightCounts, ([type, count]) => ({ type, count })),
    },
  }
}

export function locationPresentation(location: Location): {
  ratings: TrailRatings | undefined
  details: TrailDetails
} {
  const rating = location.ratings
  const half = (value: number | null | undefined) => {
    if (value == null) {
      return null
    }

    if (value === -1) {
      return -1
    }

    return value / 2
  }

  return {
    ratings:
      rating &&
      [
        rating.facilities,
        rating.maintenance,
        rating.resupplies,
        rating.public_transport,
        rating.difficulty,
      ].some((score) => score != null)
        ? {
            facilities: half(rating.facilities),
            maintenance: half(rating.maintenance),
            resupplies: half(rating.resupplies),
            publicTransport: half(rating.public_transport),
            difficulty: half(rating.difficulty),
          }
        : undefined,
    details: {
      hikingMonths: location.hiking_months ?? [],
      waterSources: location.water_sources.toSorted(compareWaterSources),
      overnightOptions: [
        ...new Set(location.overnight_options.map((type) => accommodationType(type))),
      ],
      overnightRestrictions: location.overnight_restrictions.map((type) => restrictions[type]),
      seasonNote: location.season_note ?? null,
      overnightNote: location.overnight_restrictions_note ?? null,
    },
  }
}
