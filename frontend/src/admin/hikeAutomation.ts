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
  journey: new Set(['actual_start_at', 'actual_end_at']),
  route: new Set(['distance_km', 'ascent_m']),
  geography: new Set([
    'start_point',
    'end_point',
    'start_latitude',
    'start_longitude',
    'end_latitude',
    'end_longitude',
    'stop_stage',
    'stop_latitude',
    'stop_longitude',
  ]),
  'overnight-stays': new Set([...overnightStayEntryFields, 'stays']),
  'stage-completion': new Set(['status', 'completion_date', 'completion_at']),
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
