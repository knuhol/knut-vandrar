import type { hikeWorkspaceSections } from './hikeWorkspace'

type Section = (typeof hikeWorkspaceSections)[number][0]

export const overnightStayEntryFields = [
  'accommodation',
  'latitude',
  'longitude',
  'firstDate',
  'nights',
  'arrival_at',
  'departure_at',
] as const

// These paths identify editable fields that an existing workflow can populate.
const automaticFields: Partial<Record<Section, ReadonlySet<string>>> = {
  journey: new Set(['english.title', 'time_zone', 'actual_start_at', 'actual_end_at']),
  route: new Set(['location_id', 'distance_km', 'ascent_m']),
  geography: new Set([
    'start_point',
    'end_point',
    'start_latitude',
    'start_longitude',
    'end_latitude',
    'end_longitude',
  ]),
  'overnight-stays': new Set(overnightStayEntryFields),
  'stage-completion': new Set(['completion_date', 'completion_at']),
  gallery: new Set(['sv.alt', 'cs.alt', 'sv.caption', 'cs.caption']),
  achievements: new Set(['sv.title', 'cs.title', 'sv.description', 'cs.description']),
  translations: new Set(['title', 'tagline', 'summary_markdown', 'description_markdown']),
  'geographic-label-translations': new Set(['sv.geographic_label', 'cs.geographic_label']),
}

export function canPopulateHikeField(section: Section, field: string) {
  return automaticFields[section]?.has(field) ?? false
}

export function canPopulateHikeSection(section: Section, applicableFields: readonly string[]) {
  return (
    applicableFields.length > 0 &&
    applicableFields.every((field) => canPopulateHikeField(section, field))
  )
}
