import { Chip } from '@mui/material'
import styles from './DraftBadge.module.scss'

import messages from '@/admin/messages/en.json'

export function DraftBadge({ published = false }: { published?: boolean }) {
  return (
    <Chip
      size="small"
      label={published ? messages.published : messages.draft}
      variant="outlined"
      className={styles.badge}
      data-published={published || undefined}
    />
  )
}
