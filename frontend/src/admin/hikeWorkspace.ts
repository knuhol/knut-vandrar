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
  translations: 'englishContent',
  'geographic-label-translations': 'geography',
}

export const hikePanelFields = {
  timeline: ['planned_start_at', 'planned_end_at', 'actual_start_at', 'actual_end_at'],
  selectedRoute: [
    'location_id',
    'track_collection_id',
    'route_direction',
    'start_stage',
    'end_stage',
  ],
  metrics: ['distance_km', 'ascent_m'],
  namedRoute: ['named_route_name', 'named_route_url'],
  stoppingPoint: ['stop_stage', 'stop_latitude', 'stop_longitude'],
  introduction: ['english.tagline', 'english.summary_markdown'],
  manuscript: 'english.description_markdown',
}

const scopes = {
  journey: ['english.title', 'tag_ids', 'status', 'time_zone', ...hikePanelFields.timeline],
  route: [
    ...hikePanelFields.selectedRoute,
    ...hikePanelFields.metrics,
    ...hikePanelFields.namedRoute,
  ],
  geography: [
    'english.geographic_label',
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
  supplementary: ['tracking_start_at', 'tracking_end_at'],
}
export type HikeFieldScope = keyof typeof scopes

export function hikeFieldScopes(schema: Schema) {
  const paths = Object.entries(schema.properties ?? {}).flatMap(([key, field]) =>
    key === 'english'
      ? Object.keys(nonNull(field).properties ?? {}).map((name) => 'english.' + name)
      : [key],
  )
  const assigned = new Set(Object.values(scopes).flat())
  return {
    ...scopes,
    journey: [...scopes.journey, ...paths.filter((path) => !assigned.has(path))],
  }
}

export function ownsField(fields: string[], path: string[]) {
  const name = path.join('.')
  return fields.some(
    (field) => field === name || name.startsWith(field + '.') || field.startsWith(name + '.'),
  )
}
