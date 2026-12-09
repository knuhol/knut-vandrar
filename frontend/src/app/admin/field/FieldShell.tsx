import { Stack } from '@mui/material'
import type { ReactNode } from 'react'
import { editorPanelGap } from '../ui/adminFormLayout'

export function FieldShell({ children }: { children: ReactNode }) {
  return (
    <Stack
      component="main"
      gap={editorPanelGap}
      sx={{
        width: '100%',
        flex: 1,
        maxWidth: '40rem',
        boxSizing: 'border-box',
        mx: 'auto',
        px: { xs: 1.5, sm: 2 },
        pt: { xs: 1.5, sm: 2 },
        pb: 'calc(32px + env(safe-area-inset-bottom, 0px))',
        '& section :has(> h2.MuiTypography-root) > svg.tabler-icon': {
          width: 18,
          height: 18,
          strokeWidth: 2,
          flexShrink: 0,
        },
      }}
    >
      {children}
    </Stack>
  )
}
