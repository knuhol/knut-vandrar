import type { ReactNode } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import { EntityIcon, WorkspaceIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import styles from './ResourceListHeader.module.scss'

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
  resource: EntityListingResource | 'api-access'
  label: string
  identities?: readonly Identity[]
  accent?: Identity
  create?: { href: string; entity: string }
  children?: ReactNode
}) {
  const entity = resourceIdentity(resource)
  const icons = identities ?? (entity ? [entity] : [])

  return (
    <Stack direction="row" className={styles.header}>
      <Typography variant="h5" component="h1" className={styles.heading}>
        {resource === 'api-access' && <WorkspaceIcon resource={resource} />}
        {icons.length > 0 && (
          <Stack component="span" direction="row" className={styles.icons}>
            {icons.map((icon) => (
              <EntityIcon key={icon} entity={icon} accent={accent} size={23} />
            ))}
          </Stack>
        )}
        {label}
      </Typography>
      <Stack direction="row" spacing={1} className={styles.actions}>
        {children}
        {create && <Button href={create.href}>{entityActionLabel('create', create.entity)}</Button>}
      </Stack>
    </Stack>
  )
}
