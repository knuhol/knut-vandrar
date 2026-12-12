import { Button, Stack, type ButtonProps } from '@mui/material'
import type { ReactNode } from 'react'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './EditorActions.module.scss'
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
      className={styles.actions}
      data-inline={inline || undefined}
      data-align-start={alignItems === 'flex-start' || undefined}
      data-distribute={distribute || undefined}
    >
      {children}
    </Stack>
  )
  return explanation ? (
    <Stack className={styles.explanation}>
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
    <Stack data-entity-actions className={styles.group}>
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
      className={styles.message}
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
      className={styles.action}
    >
      {children}
    </Button>
  )
}
