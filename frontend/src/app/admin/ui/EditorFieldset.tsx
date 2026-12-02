import { Stack } from '@mui/material'
import type { ReactNode } from 'react'

export function EditorFieldset({
  children,
  disabled,
  spacing = 0,
}: {
  children: ReactNode
  disabled?: boolean
  spacing?: number
}) {
  return (
    <Stack
      component="fieldset"
      disabled={disabled}
      gap={spacing}
      sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}
    >
      {children}
    </Stack>
  )
}
