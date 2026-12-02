import { Stack } from '@mui/material'
import type { ReactNode } from 'react'

export function EditorActionRow({
  children,
  inline = false,
}: {
  children: ReactNode
  inline?: boolean
}) {
  return (
    <Stack
      direction="row"
      useFlexGap
      flexWrap="wrap"
      alignItems="center"
      gap={1.5}
      sx={{ pt: inline ? 0 : 2 }}
    >
      {children}
    </Stack>
  )
}
