import { Chip } from '@mui/material'

import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'

export function UnsavedBadge({ id, label = messages.unsaved }: { id?: string; label?: string }) {
  return (
    <Chip
      id={id}
      size="small"
      label={label}
      sx={{ bgcolor: adminColor('persistence', 'unsaved'), color: 'common.black' }}
    />
  )
}
