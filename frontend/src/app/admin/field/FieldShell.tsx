import { Stack } from '@mui/material'
import type { ReactNode } from 'react'

export function FieldShell({ children }: { children: ReactNode }) {
  return (
    <Stack
      component="main"
      spacing={1.5}
      sx={{
        width: '100%',
        maxWidth: '40rem',
        boxSizing: 'border-box',
        mx: 'auto',
        p: { xs: 1.5, sm: 2 },
      }}
    >
      {children}
    </Stack>
  )
}
