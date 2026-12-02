import { Button, Typography } from '@mui/material'

import { EditorActionRow } from './EditorActions'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export function PendingImageOperation({
  label,
  pending,
  onCancel,
}: {
  label: string
  pending: boolean
  onCancel: () => void
}) {
  return (
    <EditorActionRow inline>
      <Typography
        variant="body2"
        role="status"
        sx={{ color: adminColor('persistence', 'unsaved') }}
      >
        {label}
      </Typography>
      <Button disabled={pending} onClick={onCancel}>
        {messages.cancel}
      </Button>
    </EditorActionRow>
  )
}
