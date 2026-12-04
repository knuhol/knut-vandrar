import { Box, Paper, Stack, Typography } from '@mui/material'
import type { FromSchema } from 'fets'
import type { ReactNode } from 'react'

import { DirectoryLink, WorkspaceIcon } from './EntityList/DirectoryParts'
import { RelationshipPanel, type NamedRelation } from './EntityList/Relations'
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
  region: 'region',
  achievement: 'achievement',
  photo: 'photo',
} as const

export function TranslationWorkspaceHeading({
  resource,
  title,
  description,
  actions,
  showActions = true,
}: {
  resource: 'translations' | 'translation-configurations'
  title: string
  description?: ReactNode
  actions?: ReactNode
  showActions?: boolean
}) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      gap={2}
      alignItems={{ sm: 'start' }}
      justifyContent="space-between"
    >
      <Stack gap={0.75} minWidth={0}>
        <Stack direction="row" alignItems="center" gap={1.25}>
          <Box sx={{ color: 'primary.main', display: 'flex' }}>
            <WorkspaceIcon resource={resource} />
          </Box>
          <Typography component="h1" variant="h5">
            {title}
          </Typography>
        </Stack>
        {description && <Typography color="text.secondary">{description}</Typography>}
      </Stack>
      {actions && (
        <Box sx={{ visibility: showActions ? 'visible' : 'hidden' }} inert={!showActions}>
          {actions}
        </Box>
      )}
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
  return (
    <Box sx={{ width: 'min(218px, 100%)' }}>
      {entity ? (
        <RelationshipPanel links={[{ id: owner.id, name: owner.title, entity }]}>
          <DirectoryLink href={owner.path}>{owner.title}</DirectoryLink>
        </RelationshipPanel>
      ) : (
        <DirectoryLink href={owner.path}>{owner.title || m.viewOwner}</DirectoryLink>
      )}
    </Box>
  )
}
