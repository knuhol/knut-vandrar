import { Button, Stack, Typography } from '@mui/material'
import styles from './PendingUploadRow.module.scss'
import messages from '@/admin/messages/en.json'

export function UploadFilename({ name }: { name: string }) {
  return (
    <Typography title={name} className={styles.filename}>
      {name}
    </Typography>
  )
}

export function PendingUploadRow({
  name,
  error,
  pending,
  onRemove,
  removeLabel = messages.remove,
  compact = false,
}: {
  name: string
  error?: string
  pending: boolean
  onRemove: () => void
  removeLabel?: string
  compact?: boolean
}) {
  return (
    <Stack
      direction="row"
      useFlexGap
      className={styles.row}
      data-compact={compact || undefined}
      data-invalid={Boolean(error) || undefined}
    >
      <UploadFilename name={name} />
      {error && (
        <Typography variant={compact ? 'body2' : 'body1'} color="error">
          {error}
        </Typography>
      )}
      <Button
        variant={compact ? 'text' : undefined}
        size={compact ? 'small' : undefined}
        disabled={pending}
        onClick={onRemove}
      >
        {removeLabel}
      </Button>
    </Stack>
  )
}
