import { Chip } from '@mui/material'
import styles from './UnsavedBadge.module.scss'

import messages from '@/admin/messages/en.json'

export function UnsavedBadge({
  id,
  label = messages.unsaved,
  reserved = false,
}: {
  id?: string
  label?: string
  reserved?: boolean
}) {
  return (
    <Chip
      id={id}
      size="small"
      aria-hidden={reserved || undefined}
      label={reserved ? <span data-reserved-label={label} /> : label}
      className={styles.badge}
      data-reserved={reserved || undefined}
    />
  )
}
