import { Button, Stack } from '@mui/material'

import { AdminMessage } from './AdminMessage'
import messages from '@/admin/messages/en.json'

export function ReadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Stack spacing={0.5}>
      <AdminMessage severity="error" message={message} />
      <Button size="small" variant="text" onClick={retry}>
        {messages.retry}
      </Button>
    </Stack>
  )
}
