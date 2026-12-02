import { Chip } from '@mui/material'

import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export function DraftBadge({ published = false }: { published?: boolean }) {
  return (
    <Chip
      size="small"
      label={published ? messages.published : messages.draft}
      variant="outlined"
      sx={{
        color: adminColor('publication', published ? 'published' : 'draft'),
      }}
    />
  )
}
