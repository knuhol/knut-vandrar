import type { ReactNode } from 'react'
import { Button, Typography } from '@mui/material'
import { IconBuildingBroadcastTower } from '@tabler/icons-react'

import { AdminMessage } from '../AdminMessage/AdminMessage'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { Panel } from '../EditorPanels/EditorPanels'
import { OperationStatus } from '../PersistenceControls/PersistenceControls'
import styles from './ConnectionTestPanel.module.scss'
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
  framed = true,
  simulated = false,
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
  framed?: boolean
  simulated?: boolean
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
      {simulated ? messages.developer.testRecording : labels.test}
    </Button>
  )

  const connectedTitle = simulated
    ? messages.developer.simulatedVerified
    : labels.verification.connected
  let verificationTitle
  if (verification) {
    verificationTitle = verified ? connectedTitle : labels.verification[verification.status]
  }

  const content = (
    <>
      {testing ? (
        <OperationStatus label={labels.testing} />
      ) : error ? (
        <AdminMessage severity="error" title={labels.testFailed} message={error} />
      ) : verification ? (
        <AdminMessage
          severity={verified ? 'success' : 'error'}
          title={verificationTitle}
          message={
            verification.status === 'empty'
              ? labels.verification.empty
              : (verification.detail ?? undefined)
          }
        >
          <Typography
            component="div"
            variant="body2"
            color="text.secondary"
            className={styles.response}
          >
            {labels.lastTested}{' '}
            <time dateTime={verification.tested_at}>
              {dateTime.format(Date.parse(verification.tested_at))}
            </time>
          </Typography>
        </AdminMessage>
      ) : (
        <AdminMessage message={simulated ? messages.developer.testRequired : labels.notTested} />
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
    </>
  )

  return framed ? (
    <Panel title={title} icon={IconBuildingBroadcastTower} entity="garmin">
      {content}
    </Panel>
  ) : (
    content
  )
}
