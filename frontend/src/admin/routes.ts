import { entityResources, type Identity } from './entities'
import messages from './messages/en.json'
import { resources, type Resource } from './resources'

export const searchInputId = 'admin-search-query'

const tools = [
  { name: 'track-collections', label: messages.trackCollections.title },
  { name: 'translations', label: messages.adminNavigation.translate },
  { name: 'translation-configurations', label: messages.adminNavigation.configure },
  { name: 'garmin-inreach', label: messages.garmin.title },
  { name: 'search', label: messages.globalSearch.title },
  { name: 'field', label: messages.field.title },
  { name: 'dev-tools', label: messages.developer.title, localOnly: true },
] as const

const childSections = { photos: 'gallery', achievements: 'achievements' } as const
type ChildResource = keyof typeof childSections

function isHikeChild(name: string): name is ChildResource {
  return Object.hasOwn(childSections, name)
}

const destinations = [...resources, ...tools]
export const adminNavigation = [
  {
    label: messages.adminNavigation.content,
    names: ['hikes', 'track-collections', 'locations', 'regions', 'page-locales'],
  },
  {
    label: messages.adminNavigation.translations,
    names: ['translations', 'translation-configurations'],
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
  | { workspace: 'resource'; resource: Resource; recordId?: string }
  | { workspace: 'track-collections'; selection?: TrackSelection; creating?: boolean }
  | { workspace: 'translation-configurations'; recordId?: string; assignments?: boolean }
  | {
      workspace: Exclude<
        (typeof tools)[number]['name'],
        'track-collections' | 'translation-configurations'
      >
    }

export function adminHref(workspace: string, ...segments: string[]) {
  return ['/admin', workspace, ...segments.map((segment) => encodeURIComponent(segment))].join('/')
}

export function entityHref(link: { entity: Identity; id: string; hike_id?: string | null }) {
  const resource = entityResources[link.entity]
  if (link.hike_id && isHikeChild(resource)) {
    return adminHref('hikes', link.hike_id) + '#' + childSections[resource]
  }
  return adminHref(resource, link.id)
}

export function adminRoute(segments: string[] = []): AdminRoute | undefined {
  const [name = 'hikes', recordId] = segments
  if (segments.some((part) => !/^[\w-]+$/.test(part))) {
    return undefined
  }
  if (isHikeChild(name)) {
    return undefined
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
  if (name === 'translation-configurations') {
    return recordId === 'assignments'
      ? { workspace: name, assignments: true }
      : { workspace: name, recordId }
  }
  const resource = resources.find((item) => item.name === name)
  if (resource && !(resource.uploadOnly && recordId === 'new')) {
    return { workspace: 'resource', resource, recordId }
  }
  const tool = tools.find(
    (item) => item.name === name && item.name !== 'translation-configurations',
  )
  if (name === 'settings' && !recordId) {
    return { workspace: 'garmin-inreach' }
  }
  return tool && !recordId ? { workspace: tool.name } : undefined
}
