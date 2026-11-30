import { Chip } from '@mui/material'

import messages from '@/admin/messages/en.json'

export function DraftBadge() {
  return (
    <Chip
      size="small"
      label={messages.draft}
      sx={{ bgcolor: 'error.dark', color: 'common.white' }}
    />
  )
}
