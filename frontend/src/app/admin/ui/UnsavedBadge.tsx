import { Chip } from '@mui/material'

import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'

export function UnsavedBadge({
  id,
  label = messages.unsaved,
  reserved = false,
}: {
  id?: string
  label?: string
  reserved?: boolean
}) {
  return (
    <Chip
      id={id}
      size="small"
      aria-hidden={reserved || undefined}
      label={reserved ? <span data-reserved-label={label} /> : label}
      sx={{
        width: 'fit-content',
        visibility: reserved ? 'hidden' : undefined,
        '& [data-reserved-label]::before': { content: 'attr(data-reserved-label)' },
        bgcolor: adminColor('persistence', 'unsaved'),
        color: 'common.black',
      }}
    />
  )
}
