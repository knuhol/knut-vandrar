import messages from './messages/en.json'
import { resources, type Resource } from './resources'

const tools = [
  { name: 'track-collections', label: messages.trackCollections.title },
  { name: 'translations', label: messages.translationRequests },
  { name: 'settings', label: messages.mapshareSettings },
] as const

export const adminDestinations = [...resources, ...tools]
export interface TrackSelection {
  id: string
  review: boolean
}

export type AdminRoute =
  | { workspace: 'resource'; resource: Resource; recordId?: string }
  | { workspace: 'track-collections'; selection?: TrackSelection }
  | { workspace: Exclude<(typeof tools)[number]['name'], 'track-collections'> }

export function adminHref(workspace: string, ...segments: string[]) {
  return ['/admin', workspace, ...segments.map((segment) => encodeURIComponent(segment))].join('/')
}

export function adminRoute(segments: string[] = []): AdminRoute | undefined {
  const [name = 'hikes', recordId] = segments
  if (segments.some((part) => !/^[\w-]+$/.test(part))) {
    return undefined
  }
  if (name === 'track-collections' && recordId) {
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
  return tool && !recordId ? { workspace: tool.name } : undefined
}
