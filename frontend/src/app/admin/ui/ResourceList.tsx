import { Button } from '@mui/material'
import { Locations } from './Locations/Locations'
import { EntityList } from './EntityList/EntityList'
import { adminHref } from '@/admin/routes'
import messages from '@/admin/messages/en.json'
import { type Resource } from '@/admin/resources'

export function ResourceList({ resource }: { resource: Resource }) {
  if (resource.name === 'locations') {
    return <Locations resource={resource} />
  }
  return (
    <EntityList resource={resource.name} label={resource.label}>
      {resource.name === 'page-locales' && (
        <Button href={adminHref('translations')}>{messages.translationRequests}</Button>
      )}
    </EntityList>
  )
}
