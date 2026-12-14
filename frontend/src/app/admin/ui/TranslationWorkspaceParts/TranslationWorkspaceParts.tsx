import { Box, Paper, Stack, Typography } from '@mui/material'
import type { FromSchema } from 'fets'
import type { ReactNode } from 'react'

import { UnsavedBadge } from '../UnsavedBadge/UnsavedBadge'
import { AdminBreadcrumbs } from '../AdminBreadcrumbs/AdminBreadcrumbs'
import { DirectoryLink, WorkspaceIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import { RelationshipPanel } from '../EntityList/Relations/Relations'
import type { NamedRelation } from '../EntityList/RelationshipLink'
import styles from './TranslationWorkspaceParts.module.scss'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { translationMessages as m, type TranslationSchema } from '@/admin/managedTranslations'

export type TranslationOwner = FromSchema<TranslationSchema['TranslationOwnerRead']>
export const adminTranslationTime = adminDateTimeFormatter({ timeZone: 'Europe/Stockholm' })
const ownerIcons: Partial<Record<string, NamedRelation['entity']>> = {
  hike: 'hike',
  location: 'hikingArea',
  hikingArea: 'hikingArea',
  trail: 'trail',
  tag: 'tag',
  achievement: 'achievement',
  photo: 'photo',
} as const

export function TranslationWorkspaceHeading({
  resource,
  title,
  description,
  supportingAction,
  breadcrumbName,
  actions,
  showActions = true,
  dirty,
}: {
  resource: 'translations' | 'translation-configurations'
  title: string
  description?: ReactNode
  supportingAction?: ReactNode
  breadcrumbName?: string
  actions?: ReactNode
  showActions?: boolean
  dirty?: boolean
}) {
  return (
    <Stack className={styles.heading}>
      <AdminBreadcrumbs savedName={breadcrumbName} />
      <Stack className={styles.header} direction={{ xs: 'column', sm: 'row' }}>
        <Stack className={styles.summary} data-supporting={Boolean(supportingAction) || undefined}>
          {dirty && <UnsavedBadge />}
          <Stack className={styles.identity} data-resource={resource} direction="row">
            <Box className={styles.icon} data-resource={resource}>
              <WorkspaceIcon resource={resource} />
            </Box>
            <Typography component="h1" variant="h5" className={styles.title}>
              {title}
            </Typography>
          </Stack>
          {description && <Typography color="text.secondary">{description}</Typography>}
          {supportingAction}
        </Stack>
        {actions && (
          <Box className={showActions ? undefined : styles.hiddenActions} inert={!showActions}>
            {actions}
          </Box>
        )}
      </Stack>
    </Stack>
  )
}

export function TranslationSurface({ children }: { children: ReactNode }) {
  return (
    <Paper variant="outlined" className={styles.surface}>
      {children}
    </Paper>
  )
}

export function TranslationOwnerLink({ owner }: { owner: TranslationOwner }) {
  const entity = ownerIcons[owner.entity]
  return entity ? (
    <RelationshipPanel links={[{ id: owner.id, name: owner.title, entity, href: owner.path }]} />
  ) : (
    <DirectoryLink href={owner.path}>{owner.title || m.viewOwner}</DirectoryLink>
  )
}
