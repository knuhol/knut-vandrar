import { Chip } from '@mui/material'

import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export function DraftBadge() {
  return (
    <Chip
      size="small"
      label={messages.draft}
      variant="outlined"
      sx={{ color: adminColor('publication', 'draft') }}
    />
  )
}
