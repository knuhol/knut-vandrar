import { Box, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import { AdminBreadcrumbs } from './AdminBreadcrumbs'
import { DraftBadge } from './DraftBadge'
import { EntityActions } from './EditorActions'
import { OperationStatus } from './PersistenceControls'
import { EntityIcon } from './EntityList/DirectoryParts'
import { UnsavedBadge } from './UnsavedBadge'
import type { Identity } from '@/admin/entities'
import type { AdminBreadcrumbLink } from '@/admin/routes'

export function EntityHeader({
  entity,
  accent,
  name,
  breadcrumbName,
  breadcrumbAncestors,
  dirty,
  publication,
  metadata,
  actions,
  actionsLabel,
  relationships,
  actionErrors,
  actionInformation,
  actionProgress,
  compact = false,
}: {
  entity?: Identity
  accent?: Identity
  name: string
  breadcrumbName?: string
  breadcrumbAncestors?: readonly AdminBreadcrumbLink[]
  dirty?: boolean
  publication?: { published: boolean }
  metadata?: ReactNode
  actions?: ReactNode
  actionsLabel?: string
  relationships?: ReactNode
  actionErrors?: readonly string[]
  actionInformation?: readonly (string | false | undefined)[]
  actionProgress?: string
  compact?: boolean
}) {
  return (
    <Box sx={{ position: 'relative' }}>
      {actionProgress && <OperationStatus label={actionProgress} top />}
      <AdminBreadcrumbs savedName={breadcrumbName} additionalAncestors={breadcrumbAncestors} />
      <Stack
        component="section"
        aria-label={actionsLabel}
        gap={1.25}
        sx={{ pb: compact ? 0 : 2.5 }}
      >
        <Stack
          direction="row"
          alignItems="flex-start"
          justifyContent="space-between"
          gap={1}
          flexWrap={compact ? 'nowrap' : 'wrap'}
        >
          <Stack
            gap={1}
            alignItems="flex-start"
            sx={{ minWidth: 0, flex: compact ? '1000 1 0' : '1000 1 16rem' }}
          >
            {(publication || dirty) && (
              <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" minWidth={0}>
                {publication && <DraftBadge {...publication} />}
                {dirty && <UnsavedBadge />}
              </Stack>
            )}
            <Typography
              component="h1"
              variant="h5"
              sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, maxWidth: '100%' }}
            >
              {entity && (
                <Box
                  component="span"
                  sx={{
                    display: 'inline-flex',
                    height: '1lh',
                    alignItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <EntityIcon entity={entity} accent={accent} size={22} />
                </Box>
              )}
              <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                {name}
              </Box>
            </Typography>
            {metadata}
          </Stack>
          {actions && (
            <EntityActions errors={actionErrors} information={actionInformation}>
              {actions}
            </EntityActions>
          )}
        </Stack>
        {relationships}
      </Stack>
    </Box>
  )
}
