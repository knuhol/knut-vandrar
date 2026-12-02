import messages from './messages/en.json'
import { nonNull, type Schema } from './resources'

const names = messages.hikeEditor.sections
export const hikeWorkspaceSections = [
  ['journey', messages.hikeEditor.general],
  ['route', names.route],
  ['geography', names.geography],
  ['englishContent', names.article],
  ['cards', names.cards],
  ['supplementary', names.tracking],
  ['overnight-stays', names.overnights],
  ['stage-completion', names.stages],
  ['gallery', names.photos],
  ['achievements', names.achievements],
  ['translations', messages.hikeEditor.hikeTranslations],
  ['geographic-label-translations', messages.hikeEditor.geoTranslations],
] as const

export const hikeSectionAliases: Record<string, string> = {
  general: 'journey',
  article: 'englishContent',
  statistics: 'route',
  stoppingPoint: 'geography',
  tracking: 'supplementary',
  overnights: 'overnight-stays',
  stages: 'stage-completion',
  photos: 'gallery',
  image: 'gallery',
  details: 'journey',
}

export const hikePanelFields = {
  timeline: ['planned_start_at', 'planned_end_at', 'actual_start_at', 'actual_end_at'],
  selectedRoute: ['location_id', 'track_collection_id', 'route_scope', 'start_stage', 'end_stage'],
  metrics: ['distance_km', 'ascent_m'],
  classification: ['direction', 'is_loop', 'named_route_name', 'named_route_url'],
  stoppingPoint: ['stop_stage', 'stop_latitude', 'stop_longitude'],
  introduction: ['english.tagline', 'english.summary_markdown'],
  manuscript: 'english.description_markdown',
}

const scopes = {
  journey: ['english.title', 'time_zone', ...hikePanelFields.timeline],
  lifecycle: ['status'],
  route: [
    ...hikePanelFields.selectedRoute,
    ...hikePanelFields.metrics,
    ...hikePanelFields.classification,
  ],
  geoLabel: ['english.geographic_label'],
  geography: [
    'start_point',
    'end_point',
    'start_latitude',
    'start_longitude',
    'end_latitude',
    'end_longitude',
    ...hikePanelFields.stoppingPoint,
  ],
  englishContent: [...hikePanelFields.introduction, hikePanelFields.manuscript],
  cards: ['cards'],
  overnights: ['overnights_recorded_at', 'overnights'],
}
export type HikeFieldScope = keyof typeof scopes

export function hikeFieldScopes(schema: Schema, changingLifecycle = false) {
  const paths = Object.entries(schema.properties ?? {}).flatMap(([key, field]) =>
    key === 'english'
      ? Object.keys(nonNull(field).properties ?? {}).map((name) => 'english.' + name)
      : [key],
  )
  const assigned = new Set(Object.values(scopes).flat())
  const journey = changingLifecycle
    ? scopes.journey.filter((path) => !hikePanelFields.timeline.includes(path))
    : scopes.journey
  return {
    ...scopes,
    journey: [...journey, ...paths.filter((path) => !assigned.has(path))],
    lifecycle: changingLifecycle
      ? [...scopes.lifecycle, ...hikePanelFields.timeline]
      : scopes.lifecycle,
  }
}

export function ownsField(fields: string[], path: string[]) {
  const name = path.join('.')
  return fields.some(
    (field) => field === name || name.startsWith(field + '.') || field.startsWith(name + '.'),
  )
}
