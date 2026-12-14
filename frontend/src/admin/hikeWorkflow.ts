import messages from './messages/en.json'
import { hikeTranslationBlockerSection, savedTranslationBlockers } from './managedTranslations'
import { pluralCount } from './plural'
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

export function incompleteHikeCoordinates(hike: Record<string, Json>) {
  const points = hike.status === 'aborted' ? ['start', 'end', 'stop'] : ['start', 'end']
  return points.flatMap((point) => {
    const pair = [point + '_latitude', point + '_longitude']
    const missing = pair.filter((key) => hike[key] == null)

    return missing.length === 1 ? missing : []
  })
}

export function isHikePublicationField(path: string[], status: Json) {
  if (path.length === 1) {
    return [
      'track_collection_id',
      'location_id',
      'route_direction',
      'time_zone',
      'tag_ids',
      'start_latitude',
      'start_longitude',
      'end_latitude',
      'end_longitude',
      ...requiredHikeDates(status),
    ].includes(path[0])
  }
  return path.length === 2 && path[0] === 'english' && path[1] === 'title'
}

export function hikeSectionState(section: string, hike: Record<string, Json>) {
  switch (section) {
    case 'journey': {
      const status = journey[text(hike.status)]
      const dates = status?.dates.map((field) => text(hike[field])).filter(Boolean) || []
      const ready = Boolean(hike.location_id && status && dates.length === status.dates.length)

      return {
        missingFields: ['status', 'location_id', ...(status?.dates ?? [])].filter(
          (key) => !hike[key],
        ),
        progress: ready ? ('ready' as const) : ('missing' as const),
        summary: [
          status?.label,
          hike.location_id && labels.locationSelected,
          ready && labels.datesEntered,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'route': {
      const pairIncomplete = (hike.start_stage == null) !== (hike.end_stage == null)

      let routeProgress
      if (pairIncomplete) {
        routeProgress = 'missing' as const
      } else if (hike.track_collection_id) {
        routeProgress = 'ready' as const
      } else {
        routeProgress = 'optional' as const
      }

      return {
        missingFields: pairIncomplete
          ? [hike.start_stage == null ? 'start_stage' : 'end_stage']
          : [],
        progress: routeProgress,
        summary: [
          [text(hike.start_point), text(hike.end_point)].filter(Boolean).join(' → ') ||
            (hike.track_collection_id ? labels.routeSelected : ''),
          text(hike.time_zone),
        ]
          .filter(Boolean)
          .join(' · '),
      }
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
    summary: pluralCount(count, labels[key]),
  }
}

export function initialHikeSection(hike: Json, saved: Json) {
  const source = record(saved)
  if (source.published !== false) {
    return undefined
  }

  const missing = savedTranslationBlockers(source.translation_blockers).map((item) =>
    hikeTranslationBlockerSection(item.field_type),
  )
  const next =
    ['journey', 'route', 'englishContent'].find(
      (section) => hikeSectionState(section, record(hike))?.progress === 'missing',
    ) ?? missing.at(0)

  // English titles are edited in General.
  return next === 'englishContent' ? 'journey' : (next ?? 'publish')
}
