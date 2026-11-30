import { DiscoveryControl } from './DiscoveryControl'
import { Locations } from './Locations/Locations'
import { EntityList } from './EntityList/EntityList'
import { type Resource } from '@/admin/resources'

export function ResourceList({ resource }: { resource: Resource }) {
  if (resource.name === 'locations') {
    return <Locations resource={resource} />
  }
  return (
    <EntityList resource={resource.name} label={resource.label}>
      {resource.kind === 'hike' && <DiscoveryControl />}
    </EntityList>
  )
}
