import type { CollectionHike } from '@/api/hikes'
import { siteIdentity } from '@/config/site'

export const experienceCategories = [
  'long_distance',
  'multi_day',
  'day',
] as const satisfies readonly NonNullable<CollectionHike['category']>[]
export const DRAFT_HIKES_SECTION_ID = 'draft-hikes'
const seasons = ['winter', 'spring', 'summer', 'autumn'] as const
const seasonMonths = [11, 2, 5, 8]

export function overviewMarkerLabel(hike: CollectionHike, title: string) {
  return (
    hike.hiking_locality?.trim() ||
    hike.location_name?.trim() ||
    hike.start_name?.trim() ||
    hike.geographic_label?.trim() ||
    title
  )
}

export function localYearMonth(value: string, timeZone?: string | null) {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en', { year: 'numeric', month: 'numeric', timeZone: zone })
  let formatter: Intl.DateTimeFormat
  try {
    formatter = format(timeZone ?? siteIdentity.timeZone)
  } catch {
    formatter = format(siteIdentity.timeZone)
  }
  const parts = formatter.formatToParts(new Date(value))

  return {
    year: Number(parts.find((part) => part.type === 'year')?.value),
    month: Number(parts.find((part) => part.type === 'month')?.value) - 1,
  }
}

export function collectionDates(hike: CollectionHike) {
  const first = hike.start_at ? localYearMonth(hike.start_at, hike.time_zone) : undefined
  const last = hike.end_at ? localYearMonth(hike.end_at, hike.time_zone) : undefined
  const known = first ?? last
  if (!known) {
    return { seasons: [], year: undefined }
  }
  const firstMonth = known.year * 12 + known.month
  const lastMonth = last ? last.year * 12 + last.month : firstMonth
  const firstSeason = Math.floor(((known.month + 1) % 12) / 3)
  const span = Math.min(12, Math.max(0, lastMonth - firstMonth))
  const included = new Set([seasons[firstSeason]])
  for (let offset = 1; offset <= span; offset += 1) {
    const season = seasonMonths.indexOf((known.month + offset) % 12)
    if (season >= 0) {
      included.add(seasons[season])
    }
  }

  return { seasons: [...included], year: (last ?? known).year }
}

function timestamp(value: string | null, missing: number) {
  return value ? Date.parse(value) : missing
}

function oldestFirst(a: CollectionHike, b: CollectionHike) {
  return (
    timestamp(a.start_at, Infinity) - timestamp(b.start_at, Infinity) || a.id.localeCompare(b.id)
  )
}

function newestEndFirst(a: CollectionHike, b: CollectionHike) {
  return (
    timestamp(b.actual_end_at, -Infinity) - timestamp(a.actual_end_at, -Infinity) ||
    a.id.localeCompare(b.id)
  )
}

function chooserLifecycle(hike: CollectionHike) {
  if (hike.status === 'ongoing') {
    return 0
  }
  if (hike.status === 'planned') {
    return 1
  }

  return 2
}

export function orderMapChooser(hikes: CollectionHike[]) {
  const categories = [...experienceCategories, null]
  return hikes.toSorted((a, b) => {
    const category = categories.indexOf(a.category) - categories.indexOf(b.category)
    if (category) {
      return category
    }

    const lifecycle = chooserLifecycle(a)

    return (
      lifecycle - chooserLifecycle(b) ||
      (lifecycle === 2 ? newestEndFirst(a, b) : oldestFirst(a, b))
    )
  })
}

export type HikeYearGroup = [year: number | null, hikes: CollectionHike[]]

export function groupHikesByDeparture(
  hikes: CollectionHike[],
  dateForHike = (hike: CollectionHike) => hike.start_at,
): HikeYearGroup[] {
  return [
    ...Map.groupBy(hikes.toSorted(oldestFirst), (hike) => {
      const date = dateForHike(hike)
      return date ? localYearMonth(date, hike.time_zone).year : null
    }),
  ].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
}

export function sortHikeCollection(published: CollectionHike[]) {
  const planned = published
    .filter((hike) => hike.published && hike.status === 'planned')
    .sort(oldestFirst)
  const plannedGroups = groupHikesByDeparture(planned)
  const historical = published
    .filter((hike) => hike.published && (hike.status === 'completed' || hike.status === 'aborted'))
    .sort(newestEndFirst)
  const archive = Map.groupBy(historical, (hike) =>
    hike.actual_end_at ? localYearMonth(hike.actual_end_at, hike.time_zone).year : null,
  )
  const groups = [...archive].sort(([a], [b]) => (b ?? -Infinity) - (a ?? -Infinity))
  const selected = experienceCategories.flatMap((category) => {
    const match = historical.find((hike) => hike.category === category)
    return match?.actual_end_at ? [match] : []
  })

  return { planned, plannedGroups, groups, historical, upcoming: planned.slice(0, 3), selected }
}
