import { Box, Paper, Stack, Typography } from '@mui/material'
import type { FromSchema } from 'fets'
import type { ReactNode } from 'react'

import { UnsavedBadge } from './UnsavedBadge'
import { AdminBreadcrumbs } from './AdminBreadcrumbs'
import { DirectoryLink, WorkspaceIcon } from './EntityList/DirectoryParts'
import { RelationshipPanel } from './EntityList/Relations'
import type { NamedRelation } from './EntityList/RelationshipLink'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { translationMessages as m, type TranslationSchema } from '@/admin/managedTranslations'

export type TranslationOwner = FromSchema<TranslationSchema['TranslationOwnerRead']>
export const adminTranslationTime = adminDateTimeFormatter({ timeZone: 'Europe/Stockholm' })
export const translationWorkspaceSx = { p: { md: 1 }, minWidth: 0 } as const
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
    <Stack gap={0.5} minWidth={0}>
      <AdminBreadcrumbs savedName={breadcrumbName} />
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        gap={3}
        alignItems={{ sm: 'start' }}
        justifyContent="space-between"
      >
        <Stack gap={supportingAction ? 1 : 0.75} minWidth={0} alignItems="flex-start">
          {dirty && <UnsavedBadge />}
          <Stack
            direction="row"
            alignItems="flex-start"
            gap={resource === 'translations' ? 1.5 : 1}
            minWidth={0}
          >
            <Box
              sx={{
                color: 'primary.main',
                display: 'flex',
                alignItems: 'center',
                flexShrink: 0,
                height: '1lh',
                typography: 'h5',
                '& > svg': { width: resource === 'translations' ? 26 : 22, height: 'auto' },
              }}
            >
              <WorkspaceIcon resource={resource} />
            </Box>
            <Typography component="h1" variant="h5" sx={{ overflowWrap: 'anywhere' }}>
              {title}
            </Typography>
          </Stack>
          {description && <Typography color="text.secondary">{description}</Typography>}
          {supportingAction}
        </Stack>
        {actions && (
          <Box sx={{ visibility: showActions ? 'visible' : 'hidden' }} inert={!showActions}>
            {actions}
          </Box>
        )}
      </Stack>
    </Stack>
  )
}

export function TranslationSurface({ children }: { children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ bgcolor: 'var(--admin-shell-surface)', minWidth: 0 }}>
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
