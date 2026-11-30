import { Chip } from '@mui/material'

import messages from '@/admin/messages/en.json'

export function HikeImportBadge() {
  return (
    <Chip size="small" color="info" variant="outlined" label={messages.hikeImport.fieldBadge} />
  )
}
