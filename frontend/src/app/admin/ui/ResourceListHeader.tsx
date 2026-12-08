import type { ReactNode } from 'react'
import { Button, Stack, Typography } from '@mui/material'

import { EntityIcon } from './EntityList/DirectoryParts'
import { resourceIdentity, type Identity } from '@/admin/entities'
import { entityActionLabel } from '@/admin/entityActions'
import type { EntityListingResource } from '@/admin/listings'

export function ResourceListHeader({
  resource,
  label,
  identities,
  accent,
  create,
  children,
}: {
  resource: EntityListingResource
  label: string
  identities?: readonly Identity[]
  accent?: Identity
  create?: { href: string; entity: string }
  children?: ReactNode
}) {
  const entity = resourceIdentity(resource)
  const icons = identities ?? (entity ? [entity] : [])
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
      <Typography
        variant="h5"
        component="h1"
        sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0 }}
      >
        {icons.length > 0 && (
          <Stack component="span" direction="row" gap={0.5} flexShrink={0}>
            {icons.map((icon) => (
              <EntityIcon key={icon} entity={icon} accent={accent} size={23} />
            ))}
          </Stack>
        )}
        {label}
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
        {children}
        {create && <Button href={create.href}>{entityActionLabel('create', create.entity)}</Button>}
      </Stack>
    </Stack>
  )
}
