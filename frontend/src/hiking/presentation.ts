import type { AccommodationType, HikeDetails, TrailDetails } from './details'
import type { Hike } from '@/api/hikes'

export type Location = NonNullable<Hike['location']>
export type TrailTag =
  | 'mountains'
  | 'lowlands'
  | 'coastal'
  | 'loop'
  | 'aboveArcticCircle'
  | 'crossesArcticCircle'
  | 'waymarked'
  | 'partlyWaymarked'
  | 'unmarked'
  | 'nationalPark'
  | 'boatConnectionRequired'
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
      direction: hike.direction ?? null,
      scope: hike.route_scope,
      isLoop: hike.is_loop ?? null,
      namedRoute:
        hike.route_scope === 'named_hiking_route' && hike.named_route_name
          ? { name: hike.named_route_name, url: hike.named_route_url ?? null }
          : null,
      stages:
        hike.start_stage != null && hike.end_stage != null
          ? { start: hike.start_stage, end: hike.end_stage }
          : null,
      achievements: hike.achievements,
      overnights: Array.from(overnightCounts, ([type, count]) => ({ type, count })),
    },
  }
}

export function locationPresentation(location: Location): {
  tags: TrailTag[]
  ratings: TrailRatings | undefined
  details: TrailDetails
} {
  const tags: TrailTag[] = [...location.terrains]
  if (location.is_national_park) {
    tags.push('nationalPark')
  }
  if (location.is_loop) {
    tags.push('loop')
  }
  if (location.arctic_circle_position === 'north') {
    tags.push('aboveArcticCircle')
  }
  if (location.arctic_circle_position === 'crosses') {
    tags.push('crossesArcticCircle')
  }
  if (location.waymarking) {
    tags.push(
      (
        {
          waymarked: 'waymarked',
          partly_waymarked: 'partlyWaymarked',
          unmarked: 'unmarked',
        } as const
      )[location.waymarking],
    )
  }
  if (location.boat_connection_required) {
    tags.push('boatConnectionRequired')
  }
  const rating = location.ratings
  const half = (value: number | null | undefined) =>
    value == null ? null : value === -1 ? -1 : value / 2
  return {
    tags,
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
      waterSources: location.water_sources,
      overnightOptions: [
        ...new Set(location.overnight_options.map((type) => accommodationType(type))),
      ],
      overnightRestrictions: location.overnight_restrictions.map((type) => restrictions[type]),
      seasonNote: location.season_note ?? null,
      overnightNote: location.overnight_restrictions_note ?? null,
    },
  }
}

export type VisibleHikeCard = Hike['cards'][number] | NonNullable<Hike['live_tracking']>

export function visibleHikeCards(
  hike: Pick<Hike, 'status' | 'cards' | 'live_tracking'>,
): VisibleHikeCard[] {
  if (hike.live_tracking && (hike.status === 'planned' || hike.status === 'ongoing')) {
    return [hike.live_tracking, ...hike.cards]
  }
  return hike.cards
}
