import { Button, Stack } from '@mui/material'
import type { ReactNode } from 'react'

export function EditorActionRow({
  children,
  inline = false,
  align = 'panel',
  distribute = false,
}: {
  children: ReactNode
  inline?: boolean
  align?: 'panel' | 'input'
  distribute?: boolean
}) {
  return (
    <Stack
      data-editor-field-actions={align === 'input' || undefined}
      direction="row"
      useFlexGap
      flexWrap="wrap"
      alignItems="center"
      justifyContent={distribute ? 'space-between' : undefined}
      gap={1.5}
      sx={{ pt: inline ? 0 : 2 }}
    >
      {children}
    </Stack>
  )
}

export function EditorDeleteAction({
  label,
  disabled,
  onDelete,
  children,
}: {
  label: string
  disabled: boolean
  onDelete: () => void
  children?: ReactNode
}) {
  return (
    <Stack id="danger" gap={0.5} alignItems="flex-start">
      <Button color="error" variant="outlined" disabled={disabled} onClick={onDelete}>
        {label}
      </Button>
      {children}
    </Stack>
  )
}
