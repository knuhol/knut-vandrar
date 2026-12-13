import { Button, Stack, Typography } from '@mui/material'
import { IconClock, IconGauge } from '@tabler/icons-react'

import { DeveloperPanel } from '../../ui/DeveloperPanel/DeveloperPanel'
import { FieldIcon, FieldIconText } from '../FieldInformation/FieldInformation'
import { fill } from '../fieldPresentation'
import styles from './FieldReplayControls.module.scss'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'
import { replayIcons, replaySpeeds, type ReplayAction, type ReplayState } from '@/hiking/replay'

const labels = messages.developer
const statusIcons = {
  running: replayIcons.resume,
  paused: replayIcons.pause,
  exhausted: replayIcons.stop,
}

export function FieldReplayControls({
  state,
  zone,
  pending,
  onAction,
}: {
  state: ReplayState
  zone: string
  pending: boolean
  onAction: (action: ReplayAction) => void
}) {
  const toggle = state.status === 'running' ? 'pause' : 'resume'
  return (
    <DeveloperPanel title={labels.operational}>
      <Stack direction="row" className={styles.status}>
        <FieldIconText icon={statusIcons[state.status]}>
          <Typography>{labels[state.status]}</Typography>
        </FieldIconText>
        <FieldIconText icon={IconClock}>
          <Typography component="time" dateTime={state.time}>
            {adminDateTimeFormatter({ timeZone: zone }).format(Date.parse(state.time))}
          </Typography>
        </FieldIconText>
        <FieldIconText icon={IconGauge}>
          <Typography className={styles.speed}>
            {fill(labels.speed, { speed: state.speed })}
          </Typography>
        </FieldIconText>
      </Stack>
      <Stack direction="row" className={styles.actions}>
        {(['slower', toggle, 'faster'] as const).map((action) => {
          const Icon = replayIcons[action]
          const disabled =
            pending ||
            (action === 'resume' && state.status === 'exhausted') ||
            (action === 'slower' && state.speed === replaySpeeds.at(0)) ||
            (action === 'faster' && state.speed === replaySpeeds.at(-1))

          return (
            <Button
              key={action}
              variant="outlined"
              disabled={disabled}
              startIcon={<FieldIcon icon={Icon} color="inherit" />}
              onClick={() => {
                onAction(action)
              }}
              className={styles.action}
            >
              {labels[action]}
            </Button>
          )
        })}
      </Stack>
    </DeveloperPanel>
  )
}
