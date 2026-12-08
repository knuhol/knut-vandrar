import { Button, Stack, type ButtonProps } from '@mui/material'
import type { ReactNode } from 'react'
import { FieldHelp } from './FieldHelp'
import { replayIcons } from '@/hiking/replay'

export function EditorActionRow({
  children,
  inline = false,
  align = 'panel',
  distribute = false,
  alignItems = 'center',
  explanation,
}: {
  children: ReactNode
  inline?: boolean
  align?: 'panel' | 'input'
  distribute?: boolean
  alignItems?: 'center' | 'flex-start'
  explanation?: ReactNode
}) {
  const row = (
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
  return explanation ? (
    <Stack gap={1}>
      {row}
      <FieldHelp component="div">{explanation}</FieldHelp>
    </Stack>
  ) : (
    row
  )
}

type EntityActionMessages = {
  errors?: readonly string[]
  information?: readonly (string | false | undefined)[]
}

export function EntityActions({
  children,
  errors = [],
  information = [],
}: EntityActionMessages & { children: ReactNode }) {
  const messages = [...new Set(information.filter((line): line is string => Boolean(line)))]
  return (
    <Stack
      data-entity-actions
      gap={1}
      sx={{ alignSelf: 'flex-start', flex: '1 0 auto', minWidth: 0, maxWidth: '100%' }}
    >
      {errors.length > 0 && <EntityActionMessagesArea lines={errors} error />}
      <EditorActionRow inline alignItems="flex-start">
        {children}
      </EditorActionRow>
      {messages.length > 0 && <EntityActionMessagesArea lines={messages} />}
    </Stack>
  )
}

function EntityActionMessagesArea({
  lines,
  error = false,
}: {
  lines: readonly string[]
  error?: boolean
}) {
  return (
    <Stack
      data-entity-action-messages={error ? 'error' : 'information'}
      role={error ? 'alert' : 'status'}
      gap={0.25}
      sx={{
        // Message text must not contribute to flex sizing of the action group.
        inlineSize: 0,
        minInlineSize: '100%',
        textAlign: 'left',
        overflowWrap: 'anywhere',
      }}
    >
      {[...new Set(lines)].map((line) => (
        <FieldHelp key={line} error={error}>
          {line}
        </FieldHelp>
      ))}
    </Stack>
  )
}

export function EntityAction({
  developer = false,
  children,
  ...button
}: Pick<ButtonProps, 'disabled' | 'variant' | 'color' | 'onClick' | 'id'> & {
  developer?: boolean
  children: ReactNode
}) {
  return (
    <Button
      {...button}
      data-developer={developer || undefined}
      startIcon={developer && <replayIcons.developer aria-hidden />}
      sx={developer ? { color: 'var(--developer-accent)', borderColor: 'currentColor' } : undefined}
    >
      {children}
    </Button>
  )
}
