import type { hikeWorkspaceSections } from './hikeWorkspace'
import { record, type Json } from './resources'

type Section = (typeof hikeWorkspaceSections)[number][0]

const overnightStayEntryFields = [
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

const fieldAliases: Readonly<Record<string, string>> = {
  accommodation: 'accommodation_type',
  firstDate: 'overnight_dates',
  nights: 'overnight_dates',
}

export function automationForField(groups: Record<string, Json>, field: string) {
  return Object.entries(groups).find(([, candidate]) => {
    const { fields } = record(candidate)
    return Array.isArray(fields) && fields.includes(fieldAliases[field] ?? field)
  })
}

export function sectionAutomationEnabled(
  groups: Record<string, Json>,
  applicableFields: readonly string[],
) {
  const members = applicableFields.flatMap((field) => {
    const group = automationForField(groups, field)
    return group ? [group[1]] : []
  })
  return members.length > 0 && members.every((member) => record(member).enabled === true)
}
