import { Button, Typography } from '@mui/material'
import { EditorActionRow } from '../EditorActions/EditorActions'
import styles from './PendingImageOperation.module.scss'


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
      <Typography variant="body2" role="status" className={styles.status}>
        {label}
      </Typography>
      <Button disabled={pending} onClick={onCancel}>
        {messages.cancel}
      </Button>
    </EditorActionRow>
  )
}
