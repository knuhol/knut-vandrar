import { Button } from '@mui/material'

import { AdminMessage } from './AdminMessage/AdminMessage'
import messages from '@/admin/messages/en.json'

export function ReadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <AdminMessage
      severity="error"
      message={message || messages.loadFailed}
      action={
        <Button size="small" variant="text" onClick={retry}>
          {messages.retry}
        </Button>
      }
    />
  )
}
