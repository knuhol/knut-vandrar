import { Box, type Theme } from '@mui/material'
import type { SystemStyleObject } from '@mui/system'
import type { ReactNode } from 'react'

import { editorSectionDensitySx } from './EditorPanels'

export function EditorWorkspace({
  children,
  sx = {},
}: {
  children: ReactNode
  sx?: SystemStyleObject<Theme>
}) {
  return (
    <Box
      data-editor-workspace
      sx={[
        {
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
          ...editorSectionDensitySx,
          '--admin-field-label-width': '7rem',
          '& label.MuiInputLabel-root:not(.Mui-error):not(.Mui-focused)': {
            color: 'text.secondary',
          },
        },
        sx,
      ]}
    >
      {children}
    </Box>
  )
}
