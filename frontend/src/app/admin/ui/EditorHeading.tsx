import { Stack } from '@mui/material'
import type { ReactNode } from 'react'

import { EditorActionRow } from './EditorActions'

export function EditorHeading({
  identity,
  badges,
  metadata,
  actions,
  actionsLabel,
  relationships,
}: {
  identity: ReactNode
  badges?: ReactNode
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
          {badges && (
            <Stack direction="row" gap={1} alignItems="center">
              {badges}
            </Stack>
          )}
          {identity}
          {metadata}
        </Stack>
        {actions && <EditorActionRow inline>{actions}</EditorActionRow>}
      </Stack>
      {relationships && (
        <Stack direction="row" alignItems="flex-start" flexWrap="wrap" gap={1.5}>
          {relationships}
        </Stack>
      )}
    </Stack>
  )
}
