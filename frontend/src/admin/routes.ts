import { entityResources, type Identity } from './entities'
import messages from './messages/en.json'
import { resources, type Resource } from './resources'

export const searchInputId = 'admin-search-query'

const tools = [
  { name: 'track-collections', label: messages.trackCollections.title },
  { name: 'translations', label: messages.managedTranslations.title },
  { name: 'translation-configurations', label: messages.managedTranslations.configurations },
  { name: 'garmin-inreach', label: messages.garmin.title },
  { name: 'search', label: messages.globalSearch.title },
  { name: 'field', label: messages.field.title },
  { name: 'dev-tools', label: messages.developer.title, localOnly: true },
] as const

export const childSections = { photos: 'gallery', achievements: 'achievements' } as const
export type ChildResource = keyof typeof childSections

export function isHikeChild(name: string): name is ChildResource {
  return Object.hasOwn(childSections, name)
}

export function hikeSectionHref(hikeId: string, resource: ChildResource) {
  return adminHref('hikes', hikeId) + '#' + childSections[resource]
}

const destinations = [...resources, ...tools]
export const adminNavigation = [
  {
    label: messages.adminNavigation.hiking,
    names: ['hikes', 'track-collections', 'locations', 'regions'],
  },
  {
    label: messages.adminNavigation.content,
    names: ['page-locales', 'translations', 'translation-configurations'],
  },
  { label: messages.adminNavigation.system, names: ['garmin-inreach', 'dev-tools'] },
].map(({ label, names }) => ({
  label,
  destinations: names.map((name) => {
    const destination = destinations.find((item) => item.name === name)
    if (!destination) {
      throw new Error('Unknown admin destination ' + name)
    }
    return destination
  }),
}))
export interface TrackSelection {
  id: string
  review: boolean
}

export type AdminRoute =
  | { workspace: 'resource'; resource: Resource; recordId?: string; hikeId?: string }
  | { workspace: 'choose-hike'; child: ChildResource }
  | { workspace: 'track-collections'; selection?: TrackSelection; creating?: boolean }
  | { workspace: Exclude<(typeof tools)[number]['name'], 'track-collections'> }

export function adminHref(workspace: string, ...segments: string[]) {
  return ['/admin', workspace, ...segments.map((segment) => encodeURIComponent(segment))].join('/')
}

export function entityHref(link: { entity: Identity; id: string; hike_id?: string | null }) {
  const resource = entityResources[link.entity]
  return link.hike_id
    ? adminHref('hikes', link.hike_id, resource, link.id)
    : adminHref(resource, link.id)
}

export function adminRoute(segments: string[] = []): AdminRoute | undefined {
  const [name = 'hikes', recordId] = segments
  if (segments.some((part) => !/^[\w-]+$/.test(part))) {
    return undefined
  }
  if (
    name === 'hikes' &&
    recordId &&
    recordId !== 'new' &&
    segments.length === 4 &&
    isHikeChild(segments[2]) &&
    segments[3] !== 'new'
  ) {
    const resource = resources.find((item) => item.name === segments[2])
    return resource && { workspace: 'resource', resource, recordId: segments[3], hikeId: recordId }
  }
  if (
    isHikeChild(name) &&
    segments.length <= 2 &&
    (!recordId || (name === 'achievements' && recordId === 'new'))
  ) {
    return { workspace: 'choose-hike', child: name }
  }
  if (name === 'track-collections' && recordId) {
    if (recordId === 'new' && segments.length === 2) {
      return { workspace: name, creating: true }
    }
    const review = recordId === 'reviews'
    if (segments.length !== (review ? 3 : 2)) {
      return undefined
    }
    return { workspace: name, selection: { id: review ? segments[2] : recordId, review } }
  }
  if (segments.length > 2) {
    return undefined
  }
  const resource = resources.find((item) => item.name === name)
  if (resource && !(resource.uploadOnly && recordId === 'new')) {
    return { workspace: 'resource', resource, recordId }
  }
  const tool = tools.find((item) => item.name === name)
  if (name === 'settings' && !recordId) {
    return { workspace: 'garmin-inreach' }
  }
  return tool && !recordId ? { workspace: tool.name } : undefined
}
