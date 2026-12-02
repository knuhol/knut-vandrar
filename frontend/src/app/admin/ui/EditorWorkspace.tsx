import { Box } from '@mui/material'
import type { ReactNode } from 'react'

import { EditorEntity } from './EditorPanels'
import type { Identity } from '@/admin/entities'

export function EditorWorkspace({
  children,
  backgroundWritePending = false,
  keepSaveDivider = false,
  entity,
}: {
  children: ReactNode
  backgroundWritePending?: boolean
  keepSaveDivider?: boolean
  entity?: Identity
}) {
  return (
    <Box
      data-editor-workspace
      sx={{
        // The sticky index owns the mobile side gutters. Keep the form inset below it.
        '& [data-section-index]': (theme) => ({
          [theme.breakpoints.down('md')]: {
            borderStyle: 'solid',
            borderWidth: 0,
            borderInlineWidth: theme.spacing(2),
            borderBottomWidth: theme.spacing(1),
            borderColor: 'background.paper',
            borderRadius: 0,
            '& + *': { mx: 2 },
          },
        }),
        ...(backgroundWritePending && { '& [data-background-lock]': { display: 'none' } }),
        ...(!keepSaveDivider && { '& [data-persistence]': { borderTop: 0 } }),
      }}
    >
      <EditorEntity.Provider value={entity}>{children}</EditorEntity.Provider>
    </Box>
  )
}
