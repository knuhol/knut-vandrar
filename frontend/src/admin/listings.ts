import type { FromSchema, NormalizeOAS } from 'fets'

import { adminLocales } from './locales'
import messages from './messages/en.json'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']
export type AdminListItem = FromSchema<Schemas['AdminListItem']>
export type Relation = FromSchema<Schemas['ListingRelation']>
type ListingParameter =
  (typeof openapi.paths)['/api/admin-listings/{resource}']['get']['parameters'][number]
export type EntityListingResource = Extract<
  ListingParameter,
  { in: 'path'; name: 'resource' }
>['schema']['enum'][number]

const labels = messages.entityList
const lifecycle = messages.hikeWorkflow
export const listingFilters: Partial<
  Record<EntityListingResource, { label: string; all: string; options: Record<string, string> }>
> = {
  hikes: {
    label: labels.lifecycle,
    all: labels.allStatuses,
    options: {
      planned: lifecycle.planned,
      ongoing: lifecycle.ongoing,
      completed: lifecycle.completed,
      aborted: lifecycle.aborted,
    },
  },
  locations: {
    label: labels.locationKind,
    all: labels.allKinds,
    options: { trail: messages.locationDirectory.trails, area: messages.locationDirectory.areas },
  },
  'page-locales': {
    label: labels.language,
    all: labels.allLanguages,
    options: Object.fromEntries(adminLocales.map((locale) => [locale, labels.languages[locale]])),
  },
  'track-collections': {
    label: labels.attachment,
    all: labels.allAttachments,
    options: messages.trackCollections.categories,
  },
}

export function listingSorts(resource: EntityListingResource): Record<string, string> {
  const names = { 'title-asc': labels.titleAscending, 'title-desc': labels.titleDescending }
  return resource === 'hikes' ? { recent: labels.recent, ...names } : names
}
