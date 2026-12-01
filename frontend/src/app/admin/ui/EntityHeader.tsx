import { Box, Stack, Typography } from '@mui/material'

import { DraftBadge } from './DraftBadge'
import { EntityIcon } from './EntityList/DirectoryParts'
import { isLifecycleStatus, LifecycleStatus } from './LifecycleStatus'
import { UnsavedBadge } from './UnsavedBadge'
import type { Identity } from '@/admin/entities'

export function EntityHeader({
  entity,
  name,
  unsaved,
  draft,
  status,
}: {
  entity?: Identity
  name: string
  unsaved?: boolean
  draft?: boolean
  status?: unknown
}) {
  return (
    <Stack component="header" spacing={1} alignItems="flex-start">
      {(unsaved || draft) && (
        <Stack direction="row" spacing={1} alignItems="center">
          {unsaved && <UnsavedBadge />}
          {draft && <DraftBadge />}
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
            <EntityIcon entity={entity} size={22} />
          </Box>
        )}
        <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {name}
        </Box>
      </Typography>
      {isLifecycleStatus(status) && <LifecycleStatus status={status} />}
    </Stack>
  )
}
