import { useId, type ReactNode, type RefObject } from 'react'
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'

export function AdminDialog({
  open,
  onClose,
  title,
  leading,
  describedBy,
  focusOnOpen,
  compact = false,
  presentation,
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
  presentation?: 'field'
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
        paper:
          compact || presentation === 'field'
            ? {
                sx: {
                  ...(compact && { minWidth: 0, m: 2 }),
                  ...(presentation === 'field' && {
                    '& .MuiDialogTitle-root': { typography: 'subtitle1' },
                    '& :is(.MuiButton-root, .MuiDialogContentText-root, .MuiFormLabel-root, .MuiInputBase-input)':
                      { typography: 'body1' },
                  }),
                },
              }
            : undefined,
        transition: focusOnOpen && { onEntering: () => focusOnOpen.current?.focus() },
      }}
    >
      <DialogTitle id={titleId} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {leading}
        {title}
      </DialogTitle>
      <DialogContent>{children}</DialogContent>
      <DialogActions>{actions}</DialogActions>
    </Dialog>
  )
}
