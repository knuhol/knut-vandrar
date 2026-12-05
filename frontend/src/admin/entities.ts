import {
  Award,
  Camera,
  FileText,
  Footprints,
  Tag,
  Mountain,
  Route,
  Satellite,
  Waypoints,
} from 'lucide-react'

import { adminColor, type adminColors } from './palette'

export type Identity = keyof typeof adminColors.entity
export const entityIcons = {
  photo: Camera,
  achievement: Award,
  hike: Footprints,
  trail: Route,
  hikingArea: Mountain,
  tag: Tag,
  trackCollection: Waypoints,
  page: FileText,
  garmin: Satellite,
} satisfies Record<Identity, typeof Tag>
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
    return kind === 'area' ? 'hikingArea' : kind === 'trail' ? 'trail' : undefined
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
