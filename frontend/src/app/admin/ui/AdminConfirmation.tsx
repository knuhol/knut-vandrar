import { useEffect, useId, useRef, useState } from 'react'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material'
import { TriangleAlert } from 'lucide-react'
import type { Confirmation, Decision } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'

export function AdminConfirmation() {
  const [request, setRequest] = useState<Confirmation>()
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
  return (
    <ConfirmationDialog
      open={Boolean(request)}
      title={action?.title.replace('{subject}', request?.subject ?? '')}
      detail={request?.detail}
      label={action?.button.replace('{subject}', request?.subject ?? '')}
      destructive={action?.destructive}
      actionColor={
        action && 'destructivePrimary' in action && action.destructivePrimary ? 'error' : 'primary'
      }
      allowSaved={request?.allowSaved}
      compact={request?.action === 'armDiscovery' || request?.action === 'disarmDiscovery'}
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
  actionColor,
  allowSaved,
  compact,
  finish,
}: {
  open: boolean
  title?: string
  detail?: string
  label?: string
  destructive?: boolean
  actionColor?: 'error' | 'primary'
  allowSaved?: boolean
  compact: boolean
  finish: (decision: Decision) => void
}) {
  const id = useId()
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <Dialog
      slotProps={{
        paper: compact ? { sx: { 'body.admin-theme &': { minWidth: 0, m: 2 } } } : undefined,
        transition: {
          onEntering: () => {
            cancel.current?.focus()
          },
        },
      }}
      open={open}
      onClose={() => {
        finish(false)
      }}
      aria-labelledby={id}
      aria-describedby={id + '-detail'}
    >
      <DialogTitle id={id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {destructive && (
          <TriangleAlert aria-hidden size={22} color="var(--mui-palette-error-light)" />
        )}
        {title}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id={id + '-detail'} sx={{ whiteSpace: 'pre-line' }}>
          {detail}
        </DialogContentText>
      </DialogContent>
      <DialogActions disableSpacing>
        <Button
          variant="contained"
          color={actionColor}
          onClick={() => {
            finish(true)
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
          {messages.cancel}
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
      </DialogActions>
    </Dialog>
  )
}
