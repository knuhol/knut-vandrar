import messages from './messages/en.json'
import { record, text, type Json } from './resources'

const labels = messages.hikeWorkflow
const journey: Partial<Record<string, { label: string; dates: string[] }>> = {
  planned: { label: labels.planned, dates: ['planned_start_at', 'planned_end_at'] },
  ongoing: { label: labels.ongoing, dates: ['actual_start_at'] },
  completed: { label: labels.completed, dates: ['actual_start_at', 'actual_end_at'] },
  aborted: { label: labels.aborted, dates: ['actual_start_at', 'actual_end_at'] },
}

export function requiredHikeDates(status: Json) {
  return journey[text(status)]?.dates ?? []
}

export function isHikePublicationField(path: string[], status: Json) {
  if (path.length === 1) {
    return path[0] === 'track_collection_id' || requiredHikeDates(status).includes(path[0])
  }
  return (
    path.length === 2 &&
    ((path[0] === 'english' && path[1] === 'title') ||
      (path[0] === 'translations' && (path[1] === 'sv' || path[1] === 'cs')))
  )
}

export function hikeTranslationReady(value: Json | undefined) {
  const translation = record(value)
  return Boolean(text(translation.title).trim() && text(translation.slug).trim())
}

export function hikeSectionState(section: string, hike: Record<string, Json>) {
  switch (section) {
    case 'journey': {
      const status = journey[text(hike.status)]
      const dates = status?.dates.map((field) => text(hike[field])).filter(Boolean) || []
      const ready = Boolean(hike.location_id && status && dates.length === status.dates.length)
      return {
        missingFields: ['location_id', ...(status?.dates ?? [])].filter((key) => !hike[key]),
        progress: ready ? ('ready' as const) : ('incomplete' as const),
        summary: [
          status?.label,
          hike.location_id && labels.locationSelected,
          ready && labels.datesEntered,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'route':
      return {
        missingFields: hike.track_collection_id ? [] : ['track_collection_id'],
        progress: hike.track_collection_id ? ('ready' as const) : ('missing' as const),
        summary: [
          [text(hike.start_point), text(hike.end_point)].filter(Boolean).join(' → ') ||
            (hike.track_collection_id ? labels.routeSelected : ''),
          text(hike.time_zone),
        ]
          .filter(Boolean)
          .join(' · '),
      }
    case 'englishContent': {
      const title = text(record(hike.english).title).trim()
      return {
        missingFields: title ? [] : ['english.title'],
        progress: title ? ('ready' as const) : ('missing' as const),
        summary: title,
      }
    }
    case 'statistics': {
      const stats = [
        typeof hike.distance_km === 'number' &&
          `${String(Math.round(hike.distance_km))} ${messages.hikeImport.km}`,
        typeof hike.ascent_m === 'number' &&
          `↑ ${String(Math.round(hike.ascent_m))} ${messages.hikeImport.metres}`,
      ].filter(Boolean)
      return {
        progress: stats.length > 0 ? ('ready' as const) : ('optional' as const),
        summary: stats.join(' · '),
      }
    }
    case 'cards':
      return hikeCountState('cards', Array.isArray(hike.cards) ? hike.cards.length : 0)
    default:
      return undefined
  }
}

export function hikeCountState(
  key: 'photos' | 'achievements' | 'overnights' | 'stages' | 'cards',
  count: number,
) {
  return {
    progress: count > 0 ? ('ready' as const) : ('optional' as const),
    summary: labels[key].replace('{count}', String(count)),
  }
}

export function initialHikeSection(hike: Json, saved: Json) {
  const source = record(saved)
  if (source.published !== false) {
    return undefined
  }

  const next = unfinishedHikeSection(hike, hikeTranslationLocales(source.available_translations))
  // English titles are edited in General.
  return next === 'englishContent' ? 'journey' : (next ?? 'publish')
}

export function unfinishedHikeSection(hike: Json, translationLocales: string[]) {
  const current = record(hike)
  return (
    ['journey', 'route', 'englishContent'].find((section) =>
      ['incomplete', 'missing'].includes(hikeSectionState(section, current)?.progress ?? ''),
    ) ?? (translationLocales.length === 2 ? undefined : 'translations')
  )
}

export function hikeTranslationLocales(value: Json | undefined) {
  const translations = Array.isArray(value) ? value : []
  return ['sv', 'cs'].filter((locale) =>
    translations.some(
      (translation) =>
        record(translation).locale === locale && text(record(translation).slug).trim(),
    ),
  )
}
