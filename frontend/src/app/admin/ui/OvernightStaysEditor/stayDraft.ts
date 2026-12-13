import { automationForField, type WandAction } from '@/admin/hikeAutomation'
import { changes, fieldAt, type Change } from '@/admin/persistence'
import { record, type Json } from '@/admin/resources'
import type { OvernightStay, OvernightStayWrite } from '@/api/tracking'

export type Draft = Omit<OvernightStayWrite, 'latitude' | 'longitude' | 'overnight_dates'> & {
  latitude: string
  longitude: string
  firstDate: string
  nights: string
}

export function draftFor(stay?: OvernightStay): Draft {
  return {
    name: stay?.name ?? '',
    accommodation_type: stay?.accommodation_type ?? 'tent',
    latitude: stay ? String(stay.latitude) : '',
    longitude: stay ? String(stay.longitude) : '',
    firstDate: stay?.overnight_dates.at(0) ?? stay?.provisional_date ?? '',
    nights: String(Math.max(1, (stay?.night_count ?? 0) + Number(Boolean(stay?.provisional_date)))),
    arrival_at: stay?.arrival_at ?? null,
    departure_at: stay?.departure_at ?? null,
  }
}

export function stayValue(stay: OvernightStay): OvernightStayWrite {
  return {
    name: stay.name ?? null,
    latitude: stay.latitude,
    longitude: stay.longitude,
    accommodation_type: stay.accommodation_type,
    arrival_at: stay.arrival_at ?? null,
    departure_at: stay.departure_at ?? null,
    overnight_dates: stay.overnight_dates,
  }
}

export function stayPayload(draft: Draft): OvernightStayWrite {
  const { firstDate, nights, latitude, longitude, ...details } = draft
  const first = new Date(firstDate)
  const dates = Array.from({ length: Number(nights) }, (_, offset) => {
    const day = new Date(first)
    day.setUTCDate(first.getUTCDate() + offset)

    return day.toISOString().slice(0, 10)
  })

  return {
    ...details,
    name: details.name?.trim() || null,
    latitude: Number(latitude),
    longitude: Number(longitude),
    overnight_dates: dates,
  }
}

interface PreviewEdits {
  selection: OvernightStay
  working: OvernightStay
  payload: OvernightStayWrite
  editedFields: string[]
  previewChoices: Record<string, WandAction>
}

/**
 * Compare against the preview to find manual changes. A manually edited group
 * replaces the entire automation choice, using the last saved values for conflict checks.
 */
export function manualOverrides({
  selection,
  working,
  payload,
  editedFields,
  previewChoices,
}: PreviewEdits) {
  const saved = stayValue(selection)
  const previewed = stayValue(working)
  const known = record(selection.automation as Json)
  const touched = new Set(
    editedFields.flatMap((field) => {
      const group = automationForField(known, field)?.[0]
      return group ? [group] : []
    }),
  )
  const choices = Object.fromEntries(
    Object.entries(previewChoices).filter(([group]) => !touched.has(group)),
  )

  const fields = new Map<string, Change>()
  function include(path: string[]) {
    fields.set(path[0], { path, before: fieldAt(saved, path), value: fieldAt(payload, path) })
  }
  for (const { path } of changes(previewed, payload)) {
    include(path)
  }
  for (const group of touched) {
    const members = record(known[group]).fields
    if (!Array.isArray(members)) {
      continue
    }
    for (const field of members) {
      if (typeof field === 'string') {
        include([field])
      }
    }
  }

  return { choices, fields: [...fields.values()] }
}
