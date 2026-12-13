import {
  IconAward,
  IconCamera,
  IconFileText,
  IconFootsteps,
  IconMapRoute,
  IconPolygon,
  IconRoute,
  IconSatellite,
  IconTag,
  type TablerIcon,
} from '@tabler/icons-react'

import { adminColor, type adminColors } from './palette'

export type Identity = keyof typeof adminColors.entity
export const entityIcons = {
  photo: IconCamera,
  achievement: IconAward,
  hike: IconFootsteps,
  trail: IconRoute,
  hikingArea: IconPolygon,
  tag: IconTag,
  trackCollection: IconMapRoute,
  page: IconFileText,
  garmin: IconSatellite,
} satisfies Record<Identity, TablerIcon>
export const entityResources: Record<Identity, string> = {
  photo: 'photos',
  achievement: 'achievements',
  hike: 'hikes',
  trail: 'locations',
  hikingArea: 'locations',
  tag: 'tags',
  trackCollection: 'track-collections',
  page: 'page-locales',
  garmin: 'garmin-inreach',
}

export function resourceIdentity(resource: string, kind?: unknown): Identity | undefined {
  if (resource === 'locations') {
    if (kind === 'area') {
      return 'hikingArea'
    }

    if (kind === 'trail') {
      return 'trail'
    }

    return undefined
  }
  return (Object.keys(entityResources) as Identity[]).find(
    (key) => entityResources[key] === resource,
  )
}

export function entityTint(entity: Identity, base = 'transparent') {
  return `color-mix(in srgb, ${adminColor('entity', entity)} var(--admin-entity-tint), ${base})`
}

export function entityHeadingColor(entity: Identity) {
  const identity = adminColor('entity', entity)
  return entity === 'garmin'
    ? `color-mix(in srgb, ${identity} 78%, var(--mui-palette-text-primary))`
    : identity
}
