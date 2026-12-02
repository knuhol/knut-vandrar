import { Button, Stack, type ButtonProps } from '@mui/material'
import type { ReactNode } from 'react'

export function EditorActionRow({ children }: { children: ReactNode }) {
  return (
    <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" gap={1.5} sx={{ pt: 2 }}>
      {children}
    </Stack>
  )
}

export function EditorActionButton(
  props: Omit<ButtonProps, 'size' | 'sx' | 'style' | 'className'>,
) {
  return <Button {...props} size="medium" sx={{ minHeight: 44, textTransform: 'none' }} />
}
