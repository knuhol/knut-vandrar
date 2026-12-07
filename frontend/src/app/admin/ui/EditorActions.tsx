import { Button, Stack, type ButtonProps } from '@mui/material'
import type { ReactNode } from 'react'
import { FieldHelp } from './FieldHelp'
import messages from '@/admin/messages/en.json'

export function EditorActionRow({
  children,
  inline = false,
  align = 'panel',
  distribute = false,
  alignItems = 'center',
}: {
  children: ReactNode
  inline?: boolean
  align?: 'panel' | 'input'
  distribute?: boolean
  alignItems?: 'center' | 'flex-start'
}) {
  return (
    <Stack
      data-editor-field-actions={align === 'input' || undefined}
      direction="row"
      useFlexGap
      flexWrap="wrap"
      alignItems={alignItems}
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
  explanation,
}: {
  label: string
  disabled: boolean
  onDelete: () => void
  children?: ReactNode
  explanation?: string
}) {
  return (
    <Stack id="danger" gap={1} alignItems="flex-start">
      <EntityAction
        color="error"
        variant="outlined"
        disabled={disabled}
        onClick={onDelete}
        explanation={explanation}
      >
        {label}
      </EntityAction>
      {children}
    </Stack>
  )
}

export function EntityAction({
  explanation,
  children,
  ...button
}: Pick<ButtonProps, 'disabled' | 'variant' | 'color' | 'onClick'> & {
  explanation?: string
  children: ReactNode
}) {
  return (
    <Stack gap={1} alignItems="flex-start" sx={{ minWidth: 0, maxWidth: 'min(100%, 16rem)' }}>
      <Button {...button}>{children}</Button>
      {explanation && <FieldHelp>{explanation}</FieldHelp>}
    </Stack>
  )
}

export function entityActionLabel(action: keyof typeof messages.entityActions, entity: string) {
  return messages.entityActions[action].replace('{entity}', entity)
}
