import { Box, Stack, Typography } from '@mui/material'

import { EntityIcon } from './EntityList/DirectoryParts'
import type { Identity } from '@/admin/entities'

export function EntityHeader({
  compact = false,
  entity,
  accent,
  name,
}: {
  compact?: boolean
  entity?: Identity
  accent?: Identity
  name: string
}) {
  return (
    <Stack
      component="header"
      direction={compact ? 'row' : 'column'}
      useFlexGap
      flexWrap="wrap"
      spacing={1}
      alignItems={compact ? 'center' : 'flex-start'}
    >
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
    </Stack>
  )
}
