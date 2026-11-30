import type { FromSchema } from 'fets'
import {
  IconAward,
  IconFileText,
  IconMap,
  IconMapPin,
  IconPhoto,
  IconRoute,
  IconTrekking,
} from '@tabler/icons-react'

import { adminColor, adminColors } from './palette'
import messages from './messages/en.json'
import type { openapi } from '@/generated/openapi'

type ListingOperation = (typeof openapi.paths)['/api/admin-listings/{resource}']['get']
type ListingResource = Extract<
  ListingOperation['parameters'][number],
  { in: 'path'; name: 'resource' }
>['schema']['enum'][number]

export type AdminListItem = FromSchema<typeof openapi.components.schemas.AdminListItem>

const labels = messages.entityList
const alphabetical = {
  'title-asc': labels.titleAscending,
  'title-desc': labels.titleDescending,
}
const lifecycle = messages.hikeWorkflow
const distance = new Intl.NumberFormat('en', {
  style: 'unit',
  unit: 'kilometer',
  maximumFractionDigits: 2,
})

function hikeMetadata(item: AdminListItem) {
  const date = item.start_at
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeZone: item.time_zone ?? 'UTC',
      }).format(new Date(item.start_at))
    : ''
  return [date, item.distance_km == null ? '' : distance.format(item.distance_km)]
}

type ListingDefinition = {
  icon: typeof IconTrekking
  recentFirst?: boolean
  imageFit?: 'contain' | 'cover'
  statusColor?: (status: string) => string | undefined
  contextLabels?: Record<string, string>
  metadata?: (item: AdminListItem) => string[]
  filter?: { label: string; all: string; options: Record<string, string> }
}

export const entityListings: Record<ListingResource, ListingDefinition> = {
  hikes: {
    icon: IconTrekking,
    statusColor: (status) =>
      Object.hasOwn(adminColors.lifecycle, status)
        ? adminColor('lifecycle', status as keyof typeof adminColors.lifecycle)
        : undefined,
    recentFirst: true,
    metadata: hikeMetadata,
    filter: {
      label: labels.lifecycle,
      all: labels.allStatuses,
      options: {
        planned: lifecycle.planned,
        ongoing: lifecycle.ongoing,
        completed: lifecycle.completed,
        aborted: lifecycle.aborted,
      },
    },
  },
  locations: {
    icon: IconMapPin,
    imageFit: 'contain',
    filter: {
      label: labels.locationKind,
      all: labels.allKinds,
      options: { trail: labels.trail, area: labels.area },
    },
  },
  regions: { icon: IconMap },
  achievements: { icon: IconAward },
  photos: { icon: IconPhoto },
  'page-locales': {
    icon: IconFileText,
    contextLabels: labels.pageNames,
    filter: { label: labels.language, all: labels.allLanguages, options: labels.languages },
  },
  'track-collections': {
    icon: IconRoute,
    metadata: ({ direction }) =>
      direction === 'forward' || direction === 'backward'
        ? [messages.trackCollections[direction]]
        : [],
    filter: {
      label: labels.attachment,
      all: labels.allAttachments,
      options: messages.trackCollections.categories,
    },
  },
}

export type EntityListingResource = keyof typeof entityListings

export function listingSorts(resource: EntityListingResource) {
  return entityListings[resource].recentFirst
    ? { recent: labels.recent, ...alphabetical }
    : alphabetical
}
