import { useId, type ReactNode, type RefObject } from 'react'
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import styles from './AdminDialog.module.scss'

export function AdminDialog({
  open,
  onClose,
  title,
  leading,
  describedBy,
  focusOnOpen,
  compact = false,
  actions,
  children,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  leading?: ReactNode
  describedBy?: string
  focusOnOpen?: RefObject<HTMLElement | null>
  compact?: boolean
  actions: ReactNode
  children: ReactNode
}) {
  const titleId = useId()
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      slotProps={{
        paper: compact ? { className: styles.compactPaper } : undefined,
        transition: focusOnOpen && { onEntering: () => focusOnOpen.current?.focus() },
      }}
    >
      <DialogTitle id={titleId} className={styles.title}>
        {leading}
        {title}
      </DialogTitle>
      <DialogContent>{children}</DialogContent>
      <DialogActions>{actions}</DialogActions>
    </Dialog>
  )
}
