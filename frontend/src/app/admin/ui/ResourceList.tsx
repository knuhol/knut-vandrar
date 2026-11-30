import { Button, Stack, Typography } from '@mui/material'

import { DiscoveryControl } from './DiscoveryControl'
import { EntityList } from './EntityList/EntityList'
import messages from '@/admin/messages/en.json'
import { type Resource } from '@/admin/resources'
import { adminHref } from '@/admin/routes'

export function ResourceList({ resource }: { resource: Resource }) {
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h5" component="h1">
          {resource.label}
        </Typography>
        <Button
          data-link-kind="button"
          href={resource.uploadOnly ? undefined : adminHref(resource.name, 'new')}
          disabled={Boolean(resource.uploadOnly)}
        >
          {messages.create}
        </Button>
      </Stack>
      {resource.kind === 'hike' && <DiscoveryControl />}
      <EntityList resource={resource.name} label={resource.label} />
    </>
  )
}
