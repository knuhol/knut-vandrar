import { Button, Stack, Typography } from '@mui/material'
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
    <Stack direction="row" alignItems="center" gap={1} useFlexGap flexWrap="wrap" minWidth={0}>
      <Typography
        title={name}
        sx={{ fontFamily: 'monospace', minWidth: 0, overflowWrap: 'anywhere' }}
      >
        {name}
      </Typography>
      {error && <Typography color="error">{error}</Typography>}
      <Button disabled={pending} onClick={onRemove}>
        {removeLabel}
      </Button>
    </Stack>
  )
}
