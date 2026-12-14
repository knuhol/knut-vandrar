import { Button, Chip } from '@mui/material'
import styles from './GalleryCover.module.scss'

import messages from '@/admin/messages/en.json'

export type CoverState = 'saved' | 'pending'

export function CoverBadge({ state, overlay = false }: { state: CoverState; overlay?: boolean }) {
  const pending = state === 'pending'
  return (
    <Chip
      label={messages.galleryCover[state]}
      variant={pending ? 'filled' : 'outlined'}
      className={styles.badge}
      data-cover-state={state}
      data-overlay={overlay || undefined}
    />
  )
}

export function CoverAction({
  active,
  disabled,
  onClick,
}: {
  active: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button variant="outlined" disabled={disabled} onClick={onClick} className={styles.action}>
      {active ? messages.galleryCover.remove : messages.galleryCover.set}
    </Button>
  )
}
