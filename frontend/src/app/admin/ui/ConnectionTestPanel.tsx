import type { ReactNode } from 'react'
import { Button, Typography } from '@mui/material'
import { RadioTower } from 'lucide-react'

import { AdminMessage } from './AdminMessage'
import { EditorActionRow } from './EditorActions'
import { Panel } from './EditorPanels'
import { OperationStatus } from './PersistenceControls'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import type { MapShareOperations } from '@/admin/mapshare'
import messages from '@/admin/messages/en.json'

const labels = messages.garmin
const dateTime = adminDateTimeFormatter({ seconds: true })

export function connected(result: MapShareOperations['verification']) {
  return result?.status === 'connected' || result?.status === 'empty'
}

export function ConnectionTestPanel({
  title = labels.connectionTest,
  status,
  secondaryAction,
  verification,
  error,
  passwordDirty = false,
  testing,
  disabled,
  onTest,
}: {
  title?: string
  status?: ReactNode
  secondaryAction?: ReactNode
  verification: MapShareOperations['verification']
  error?: string
  passwordDirty?: boolean
  testing: boolean
  disabled: boolean
  onTest: () => void
}) {
  const verified = connected(verification)
  const test = (
    <Button type="button" variant="outlined" disabled={disabled} onClick={onTest}>
      {labels.test}
    </Button>
  )
  return (
    <Panel title={title} icon={RadioTower} entity="garmin">
      {testing ? (
        <OperationStatus label={labels.testing} />
      ) : error ? (
        <AdminMessage severity="error" title={labels.testFailed} message={error} />
      ) : verification ? (
        <AdminMessage
          severity={verified ? 'success' : 'error'}
          title={
            verified ? labels.verification.connected : labels.verification[verification.status]
          }
          message={
            verification.status === 'empty'
              ? labels.verification.empty
              : (verification.detail ?? undefined)
          }
        >
          <Typography component="div" variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {labels.lastTested}{' '}
            <time dateTime={verification.tested_at}>
              {dateTime.format(Date.parse(verification.tested_at))}
            </time>
          </Typography>
        </AdminMessage>
      ) : (
        <AdminMessage message={labels.notTested} />
      )}
      {passwordDirty && (
        <Typography variant="body2" color="text.secondary">
          {labels.saveBeforeTest}
        </Typography>
      )}
      {status}
      {secondaryAction ? (
        <EditorActionRow inline>
          {test}
          {secondaryAction}
        </EditorActionRow>
      ) : (
        test
      )}
    </Panel>
  )
}
