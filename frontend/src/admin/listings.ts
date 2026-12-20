import type { FromSchema, NormalizeOAS } from 'fets'
import type { CrudFilters } from '@refinedev/core'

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

export const DEFAULT_HIKE_SORT = 'recent'

export type ListingOptions = { sort: string; search: string; status: string }

export function listingQueryFilters({ sort, search, status }: ListingOptions): CrudFilters {
  return [
    { field: 'grouped', operator: 'eq', value: 'true' },
    { field: 'sort', operator: 'eq', value: sort },
    { field: 'q', operator: 'eq', value: search.trim() },
    ...(status ? [{ field: 'status', operator: 'eq' as const, value: status }] : []),
  ]
}

export function groupHikes(items: AdminListItem[]) {
  const labels = messages.directories
  const ongoing = lifecycle.ongoing
  const groups = new Map<string, AdminListItem[]>()
  for (const item of items) {
    let group = labels.undated
    if (item.status === 'ongoing') {
      group = ongoing
    } else if (item.status === 'planned') {
      group = labels.upcoming
    } else if (item.start_at) {
      group = new Intl.DateTimeFormat('en', {
        year: 'numeric',
        timeZone: item.time_zone || 'UTC',
      }).format(new Date(item.start_at))
    }
    const rows = groups.get(group) ?? []
    rows.push(item)
    groups.set(group, rows)
  }
  const years = [...groups.keys()].filter((group) => /^\d+$/.test(group))
  years.sort((a, b) => Number(b) - Number(a))

  return [ongoing, labels.upcoming, ...years, labels.undated].flatMap((title) => {
    const rows = groups.get(title)
    return rows ? [{ title, rows }] : []
  })
}
