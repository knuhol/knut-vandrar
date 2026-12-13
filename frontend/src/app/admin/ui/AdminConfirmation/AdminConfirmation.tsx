import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, DialogContentText, TextField } from '@mui/material'
import { IconInfoCircle, IconAlertTriangle, IconWand, IconWandOff } from '@tabler/icons-react'
import { AdminDialog } from '../AdminDialog/AdminDialog'
import styles from './AdminConfirmation.module.scss'

import type { Confirmation, ConfirmationText, Decision } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'

export function AdminConfirmation() {
  const [request, setRequest] = useState<Confirmation>()
  const [enteredText, setEnteredText] = useState('')
  const active = useRef<Confirmation | undefined>(undefined)
  useEffect(() => {
    function open(event: Event) {
      if (!(event instanceof CustomEvent)) {
        return
      }
      event.preventDefault()
      const next = event.detail as Confirmation
      if (active.current) {
        next.resolve(false)
        return
      }
      active.current = next
      setEnteredText('')
      setRequest(next)
    }
    window.addEventListener('admin-confirm', open)

    return () => {
      window.removeEventListener('admin-confirm', open)
      active.current?.resolve(false)
      active.current = undefined
    }
  }, [])
  function finish(ok: Decision) {
    active.current = undefined
    setRequest(undefined)
    request?.resolve(ok)
  }
  const action = request && messages.confirmActions[request.action]
  const icon = action && 'icon' in action ? action.icon : undefined

  return (
    <ConfirmationDialog
      open={Boolean(request)}
      title={action?.title.replace('{subject}', request?.subject ?? '')}
      detail={request?.detail}
      label={action?.button
        .replace('{subject}', request?.subject ?? '')
        .replace('{count}', String(request?.requestCount ?? ''))}
      leading={
        icon === 'wand' ? (
          <IconWand aria-hidden size={22} color="var(--mui-palette-primary-main)" />
        ) : icon === 'wandOff' ? (
          <IconWandOff aria-hidden size={22} color="var(--mui-palette-text-secondary)" />
        ) : undefined
      }
      informational={action && 'informational' in action && action.informational}
      destructive={
        Boolean(request?.text) || (action && 'destructive' in action && action.destructive)
      }
      actionColor={
        request?.text || (action && 'destructivePrimary' in action && action.destructivePrimary)
          ? 'error'
          : 'primary'
      }
      allowSaved={request?.allowSaved}
      compact={request?.action === 'armDiscovery' || request?.action === 'disarmDiscovery'}
      text={request?.text}
      content={request?.content}
      enteredText={enteredText}
      onTextChange={setEnteredText}
      finish={finish}
    />
  )
}

function ConfirmationDialog({
  open,
  title,
  detail,
  label,
  destructive,
  informational,
  leading,
  actionColor,
  allowSaved,
  compact,
  text,
  content,
  enteredText,
  onTextChange,
  finish,
}: {
  open: boolean
  title?: string
  detail?: string
  label?: string
  destructive?: boolean
  informational?: boolean
  leading?: ReactNode
  actionColor?: 'error' | 'primary'
  allowSaved?: boolean
  compact: boolean
  text?: ConfirmationText
  content?: ReactNode
  enteredText: string
  onTextChange: (value: string) => void
  finish: (decision: Decision) => void
}) {
  const id = useId()
  const cancel = useRef<HTMLButtonElement>(null)
  const canConfirm = !text || enteredText.trim() === text.expected.trim()

  return (
    <AdminDialog
      compact={compact}
      focusOnOpen={cancel}
      open={open}
      onClose={() => {
        finish(false)
      }}
      title={title}
      leading={
        leading ??
        (destructive ? (
          <IconAlertTriangle aria-hidden size={22} color="var(--mui-palette-error-light)" />
        ) : informational ? (
          <IconInfoCircle aria-hidden size={22} color="var(--mui-palette-primary-main)" />
        ) : undefined)
      }
      describedBy={id}
      actions={
        <>
          <Button
            variant="contained"
            color={actionColor}
            disabled={!canConfirm}
            onClick={() => {
              if (canConfirm) {
                finish(true)
              }
            }}
          >
            {label}
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            ref={cancel}
            onClick={() => {
              finish(false)
            }}
          >
            {text?.backLabel ?? messages.cancel}
          </Button>
          {allowSaved && (
            <Button
              variant="outlined"
              color="inherit"
              onClick={() => {
                finish('saved')
              }}
            >
              {messages.persistence.useSaved}
            </Button>
          )}
        </>
      }
    >
      <DialogContentText
        id={id}
        className={styles.description}
        data-has-text={Boolean(text) || undefined}
      >
        {detail}
      </DialogContentText>
      {content}
      {text && (
        <TextField
          label={text.label}
          value={enteredText}
          onChange={(event) => {
            onTextChange(event.target.value)
          }}
          autoComplete="off"
          slotProps={{ inputLabel: { required: true }, htmlInput: { 'aria-required': true } }}
          className={styles.confirmation}
        />
      )}
    </AdminDialog>
  )
}
