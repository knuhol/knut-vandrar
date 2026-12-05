import { entityResources, type Identity } from './entities'
import messages from './messages/en.json'
import { resources, type Resource } from './resources'

export const searchInputId = 'admin-search-query'

const tools = [
  { name: 'track-collections', label: messages.trackCollections.title },
  { name: 'translations', label: messages.adminNavigation.translate },
  { name: 'translation-configurations', label: messages.adminNavigation.configure },
  { name: 'garmin-inreach', label: messages.garmin.title },
  { name: 'tags', label: messages.tags.title },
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
    names: ['hikes', 'track-collections', 'locations', 'tags', 'page-locales'],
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
  | { workspace: 'tags'; recordId?: string; group?: boolean; reorder?: boolean }
  | { workspace: 'resource'; resource: Resource; recordId?: string }
  | { workspace: 'track-collections'; selection?: TrackSelection; creating?: boolean }
  | { workspace: 'translation-configurations'; recordId?: string; assignments?: boolean }
  | {
      workspace: Exclude<
        (typeof tools)[number]['name'],
        'track-collections' | 'translation-configurations' | 'tags'
      >
    }

export interface AdminBreadcrumbLink {
  label: string
  href: string
}

interface AdminBreadcrumbRoute {
  ancestors: AdminBreadcrumbLink[]
  fallback: string
  savedNameLabel?: string
}

function nestedBreadcrumb(
  workspace: string,
  label: string,
  fallback: string,
  savedNameLabel?: string,
): AdminBreadcrumbRoute {
  return { ancestors: [{ label, href: adminHref(workspace) }], fallback, savedNameLabel }
}

export function adminBreadcrumbRoute(route: AdminRoute): AdminBreadcrumbRoute | undefined {
  const { workspace } = route
  switch (workspace) {
    case 'resource': {
      const { recordId, resource } = route
      if (recordId) {
        return nestedBreadcrumb(
          resource.name,
          resource.label,
          recordId === 'new' ? messages.create + ' ' + resource.kind : resource.label,
        )
      }
      break
    }
    case 'track-collections': {
      const labels = messages.trackCollections
      if (route.creating) {
        return nestedBreadcrumb(workspace, labels.title, labels.create)
      }
      if (route.selection?.review) {
        return nestedBreadcrumb(
          workspace,
          labels.title,
          labels.review,
          messages.adminBreadcrumbs.importReview,
        )
      }
      if (route.selection) {
        return nestedBreadcrumb(workspace, labels.title, labels.title)
      }
      break
    }
    case 'translation-configurations': {
      const labels = messages.managedTranslations
      if (route.assignments) {
        return nestedBreadcrumb(workspace, labels.configurations, labels.fieldAssignments)
      }
      if (route.recordId) {
        return nestedBreadcrumb(
          workspace,
          labels.configurations,
          route.recordId === 'new' ? labels.addConfiguration : labels.configuration,
        )
      }
      break
    }
    case 'tags':
      if (route.reorder) {
        return nestedBreadcrumb(workspace, messages.tags.title, messages.tags.reorder)
      }
      if (route.recordId) {
        return nestedBreadcrumb(
          workspace,
          messages.tags.title,
          route.group
            ? route.recordId === 'new'
              ? messages.tags.newGroup
              : messages.tags.group
            : route.recordId === 'new'
              ? messages.tags.newTag
              : messages.tags.title,
          route.group ? messages.adminBreadcrumbs.tagGroup : messages.adminBreadcrumbs.tag,
        )
      }
      break
    case 'dev-tools':
    case 'field':
    case 'garmin-inreach':
    case 'search':
    case 'translations':
      break
  }
}

export function tagGroupBreadcrumb(group: { id: string; name: string }): AdminBreadcrumbLink {
  return {
    label: messages.adminBreadcrumbs.tagGroup.replace('{name}', () => group.name),
    href: adminHref('tags', 'groups', group.id),
  }
}

export function adminBreadcrumbLabel(route: AdminBreadcrumbRoute, savedName?: string) {
  const name = savedName?.trim()
  if (!name) {
    return route.fallback
  }
  return route.savedNameLabel?.replace('{name}', () => name) ?? name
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
  if (name === 'tags') {
    if (recordId === 'reorder') {
      return segments.length === 2 ? { workspace: name, reorder: true } : undefined
    }
    if (recordId === 'groups') {
      return segments.length === 3
        ? { workspace: name, group: true, recordId: segments[2] }
        : undefined
    }
    return segments.length <= 2 ? { workspace: name, recordId } : undefined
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
    (item) =>
      item.name === name && item.name !== 'translation-configurations' && item.name !== 'tags',
  )
  if (name === 'settings' && !recordId) {
    return { workspace: 'garmin-inreach' }
  }
  return tool && !recordId ? { workspace: tool.name } : undefined
}
