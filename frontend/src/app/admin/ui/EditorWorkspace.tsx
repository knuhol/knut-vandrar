import { Box } from '@mui/material'
import type { ReactNode } from 'react'

import { EditorEntity } from './EditorPanels'
import { mobileEditorInset, pixels } from './adminFormLayout'
import type { Identity } from '@/admin/entities'

export function EditorWorkspace({
  children,
  backgroundWritePending = false,
  entity,
}: {
  children: ReactNode
  backgroundWritePending?: boolean
  entity?: Identity
}) {
  return (
    <Box
      data-editor-workspace
      sx={{
        // Keep the compact navigation flush with the shell and inset the editor below it.
        '& [data-editor-section-content]': {
          mx: { xs: pixels(mobileEditorInset), md: 0 },
        },
        ...(backgroundWritePending && { '& [data-background-lock]': { display: 'none' } }),
      }}
    >
      <EditorEntity.Provider value={entity}>{children}</EditorEntity.Provider>
    </Box>
  )
}
