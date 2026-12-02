import { Box, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import { DraftBadge } from './DraftBadge'
import { EditorActionRow } from './EditorActions'
import { EntityIcon } from './EntityList/DirectoryParts'
import { UnsavedBadge } from './UnsavedBadge'
import type { Identity } from '@/admin/entities'

export function EntityHeader({
  entity,
  accent,
  name,
  dirty,
  publication,
  metadata,
  actions,
  actionsLabel,
  relationships,
}: {
  entity?: Identity
  accent?: Identity
  name: string
  dirty?: boolean
  publication?: { published: boolean; label?: string }
  metadata?: ReactNode
  actions?: ReactNode
  actionsLabel?: string
  relationships?: ReactNode
}) {
  return (
    <Stack component="section" aria-label={actionsLabel} gap={1.25} sx={{ pb: 2.5 }}>
      <Stack
        direction="row"
        alignItems="flex-start"
        justifyContent="space-between"
        gap={1}
        flexWrap="wrap"
      >
        <Stack gap={1} alignItems="flex-start" sx={{ minWidth: 0, flex: '1 1 16rem' }}>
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
                sx={{ display: 'inline-flex', height: '1lh', alignItems: 'center', flexShrink: 0 }}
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
        {actions && <EditorActionRow inline>{actions}</EditorActionRow>}
      </Stack>
      {relationships}
    </Stack>
  )
}
