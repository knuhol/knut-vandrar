import { Button, Stack, Typography } from '@mui/material'
import messages from '@/admin/messages/en.json'

export function PendingUploadRow({
  name,
  error,
  pending,
  onRemove,
}: {
  name: string
  error?: string
  pending: boolean
  onRemove: () => void
}) {
  return (
    <Stack direction="row" alignItems="center" gap={1.5}>
      <Typography noWrap title={name} sx={{ fontFamily: 'monospace', minWidth: 0 }}>
        {name}
      </Typography>
      {error && <Typography color="error">{error}</Typography>}
      <Button disabled={pending} onClick={onRemove}>
        {messages.remove}
      </Button>
    </Stack>
  )
}
