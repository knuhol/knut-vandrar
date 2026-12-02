import { Box } from '@mui/material'
import type { ReactNode } from 'react'

export function EditorWorkspace({
  children,
  backgroundWritePending = false,
  keepSaveDivider = false,
}: {
  children: ReactNode
  backgroundWritePending?: boolean
  keepSaveDivider?: boolean
}) {
  return (
    <Box
      data-editor-workspace
      sx={{
        // The sticky index owns the mobile side gutters. Keep the form inset below it.
        '& > :has(> [data-section-index])': { rowGap: { xs: 0, md: 2 } },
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
      {children}
    </Box>
  )
}
