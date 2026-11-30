import type { ReactNode } from 'react'
import { Button, Stack, Typography } from '@mui/material'

import { EntityIcon } from './EntityList/DirectoryParts'
import { resourceIdentity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import type { EntityListingResource } from '@/admin/listings'

export function ResourceListHeader({
  resource,
  label,
  createHref,
  children,
}: {
  resource: EntityListingResource
  label: string
  createHref?: string
  children?: ReactNode
}) {
  const entity = resourceIdentity(resource)
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center">
      <Typography
        variant="h5"
        component="h1"
        sx={{ display: 'flex', gap: 1, alignItems: 'center' }}
      >
        {entity && <EntityIcon entity={entity} size={23} />}
        {label}
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center">
        {children}
        {createHref && <Button href={createHref}>{messages.create}</Button>}
      </Stack>
    </Stack>
  )
}
