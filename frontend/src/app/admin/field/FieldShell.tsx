import { Stack } from '@mui/material'
import type { ReactNode } from 'react'

const fieldText = [
  '.MuiTypography-root:not(h1, h2)',
  '.MuiButton-root',
  '.MuiChip-root',
  '.MuiFormLabel-root',
  '.MuiFormHelperText-root',
  '.MuiInputBase-input',
].join(', ')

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
        px: { xs: 1.5, sm: 2 },
        pt: { xs: 1.5, sm: 2 },
        pb: 'calc(32px + env(safe-area-inset-bottom, 0px))',
        [`& :is(${fieldText})`]: {
          fontSize: '1rem',
          lineHeight: 1.5,
        },
        '& h2.MuiTypography-root': {
          fontSize: '1.125rem',
        },
        '& section :has(> h2.MuiTypography-root) > svg.lucide': {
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
