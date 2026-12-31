import { getHike, getPlannedDistance, type CollectionHike } from '@/api/hikes'
import type { OngoingHike } from '@/api/tracking'
import type { Locale } from '@/i18n/routing'

const LOOP = 'c6c1e3d0-bf80-5a6c-b304-1062037028e6'

export async function ongoingFacts(locale: Locale, ongoing: OngoingHike, rows: CollectionHike[]) {
  const row = rows.find(
    (item) => item.status === 'ongoing' && item.id === ongoing.id && item.slug === ongoing.slug,
  )
  const hike = await getHike(locale, ongoing.slug, 'public').catch(() => undefined)
  const verified =
    hike?.published === true &&
    hike.status === 'ongoing' &&
    hike.id === ongoing.id &&
    hike.translation.locale === locale &&
    hike.translation.slug === ongoing.slug
      ? hike
      : undefined
  const distance = verified?.track_collection_id
    ? await getPlannedDistance(ongoing.id, locale).catch(() => undefined)
    : undefined

  return {
    slug: ongoing.slug,
    awaiting: ongoing.awaiting_departure,
    place:
      ongoing.announcement?.geographic_label?.trim() ||
      row?.hiking_locality?.trim() ||
      row?.location_name?.trim(),
    start: verified?.start_point?.trim() || row?.start_name?.trim(),
    loop: verified?.tags?.some((tag) => tag.id === LOOP),
    sweden: row?.country_codes.length === 1 && row.country_codes[0] === 'SE',
    distance,
  }
}
export type OngoingFacts = Awaited<ReturnType<typeof ongoingFacts>>
