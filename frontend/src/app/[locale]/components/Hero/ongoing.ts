import { getHike, getPlannedMap, type CollectionHike } from '@/api/hikes'
import type { OngoingHike } from '@/api/tracking'
import type { Locale } from '@/i18n/routing'

const LOOP = 'c6c1e3d0-bf80-5a6c-b304-1062037028e6'

export async function ongoingFacts(locale: Locale, ongoing: OngoingHike, rows: CollectionHike[]) {
  // Private LOCAL replays have only a Czech translation, including on the English and Swedish homepages.
  const replay = ongoing.announcement?.private_cover
  const scope = replay ? 'viewer' : 'public'
  const hikeLocale = replay ? 'cs' : locale
  const row = rows.find(
    (item) =>
      item.published &&
      item.status === 'ongoing' &&
      item.id === ongoing.id &&
      item.slug === ongoing.slug,
  )
  const hike = await getHike(hikeLocale, ongoing.slug, scope).catch(() => undefined)
  const verified =
    hike?.published === true &&
    hike.status === 'ongoing' &&
    hike.id === ongoing.id &&
    hike.translation.locale === hikeLocale &&
    hike.translation.slug === ongoing.slug
      ? hike
      : undefined
  const plan = verified?.track_collection_id
    ? await getPlannedMap(ongoing.id, hikeLocale, scope).catch(() => undefined)
    : undefined

  const location = verified?.location?.published ? verified.location : undefined
  const name = location?.name.trim()
  const place =
    verified?.translation.hiking_locality?.trim() ||
    row?.hiking_locality?.trim() ||
    ongoing.announcement?.geographic_label?.trim() ||
    name ||
    row?.location_name?.trim()

  return {
    slug: ongoing.slug,
    hikeLocale,
    awaiting: ongoing.awaiting_departure,
    place,
    kind: place && place === name ? location?.kind : undefined,
    start: verified?.start_point?.trim() || row?.start_name?.trim(),
    loop: verified?.tags?.some((tag) => tag.id === LOOP),
    sweden: row?.country_codes.length === 1 && row.country_codes[0] === 'SE',
    distance:
      plan && Number.isFinite(plan.total) && plan.total >= 500 ? plan.total / 1000 : undefined,
  }
}
export type OngoingFacts = Awaited<ReturnType<typeof ongoingFacts>>
