import { Button, Stack, Typography } from '@mui/material'
import styles from './PendingUploadRow.module.scss'
import messages from '@/admin/messages/en.json'

export function PendingUploadRow({
  name,
  error,
  pending,
  onRemove,
  removeLabel = messages.remove,
}: {
  name: string
  error?: string
  pending: boolean
  onRemove: () => void
  removeLabel?: string
}) {
  return (
    <Stack direction="row" useFlexGap className={styles.row}>
      <Typography title={name} className={styles.filename}>
        {name}
      </Typography>
      {error && <Typography color="error">{error}</Typography>}
      <Button disabled={pending} onClick={onRemove}>
        {removeLabel}
      </Button>
    </Stack>
  )
}
