import type { Change } from '@/admin/persistence'
import { record, type Json, type Resource } from '@/admin/resources'

// Optimistic checks use the last acknowledgement, even if the draft has moved on.
export function sectionContext(
  resource: Resource,
  baseline: Record<string, Json>,
  published: boolean,
) {
  const context: Record<string, Json> = {}
  if (resource.kind === 'hike' || resource.name === 'locations' || resource.manualLocales) {
    context.published = published
  }
  if (resource.manualLocales) {
    context.page_key = baseline.page_key
    context.locale = baseline.locale
  }
  if (resource.kind === 'hike') {
    context.status = baseline.status
  }

  return context
}

export function creationRequest(
  resource: Resource,
  submitted: Record<string, Json>,
  translations: Json[],
) {
  if (!resource.manualLocales) {
    const body = { ...submitted, ...translationFields(translations) }

    return { path: resource.name, body }
  }

  // Localized page drafts carry their own text. Missing entries stay absent.
  const entries = Object.entries(record(submitted.content))
  const content = Object.fromEntries(entries.filter(([, entry]) => entry !== null))

  return {
    path: resource.name + '/drafts',
    body: { ...submitted, published: false, content },
  }
}

export function translationFields(translations: Json[]): Record<string, Json> {
  if (translations.length === 0) {
    return {}
  }

  return { translation_changes: translations }
}

interface HikeSectionWrite {
  changes: Change[]
  automationGroups: string[]
  hasDatasets: boolean
  hasTranslations: boolean
}

// Metric edits leave the inputs for the mounted stage and overnight panels unchanged.
export function changesOnlyMetrics(write: HikeSectionWrite) {
  return (
    !write.hasDatasets &&
    !write.hasTranslations &&
    write.changes.every(({ path: [field] }) => field === 'distance_km' || field === 'ascent_m') &&
    write.automationGroups.every((group) => group === 'distance' || group === 'ascent')
  )
}
