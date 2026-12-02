import { Chip } from '@mui/material'

import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export function DraftBadge({ published = false, label }: { published?: boolean; label?: string }) {
  return (
    <Chip
      size="small"
      label={label ?? (published ? messages.published : messages.draft)}
      variant="outlined"
      sx={{
        color: adminColor('publication', published ? 'published' : 'draft'),
        ...(label && {
          height: 'auto',
          minHeight: 24,
          '& .MuiChip-label': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
        }),
      }}
    />
  )
}
