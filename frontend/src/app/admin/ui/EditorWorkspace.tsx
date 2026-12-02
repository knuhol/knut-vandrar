import { Box } from '@mui/material'
import type { ReactNode } from 'react'

import { editorSectionDensitySx } from './EditorPanels'

export function EditorWorkspace({
  children,
  backgroundWritePending = false,
}: {
  children: ReactNode
  backgroundWritePending?: boolean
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
        '& label.MuiInputLabel-root:has([role=img])': {
          position: 'relative',
          pr: 5,
          minHeight: '1.5em',
          alignContent: 'center',
          '& > span:has([role=img])': {
            position: 'absolute',
            right: 0,
            top: '50%',
            transform: 'translateY(-50%)',
          },
        },
        ...(backgroundWritePending && { '& [data-background-lock]': { display: 'none' } }),
        ...editorSectionDensitySx,
        '& [data-persistence]': { borderTop: 0 },
        '--admin-field-label-width': '7rem',
        '& label.MuiInputLabel-root:not(.Mui-error):not(.Mui-focused)': {
          color: 'text.secondary',
        },
      }}
    >
      {children}
    </Box>
  )
}
