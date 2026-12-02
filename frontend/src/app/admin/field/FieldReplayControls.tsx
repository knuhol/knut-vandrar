import { Button, Stack, Typography } from '@mui/material'

import { DeveloperPanel } from '../ui/DeveloperPanel'
import { fill } from './fieldPresentation'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'
import { replayIcons, replaySpeeds, type ReplayAction, type ReplayState } from '@/hiking/replay'

const labels = messages.developer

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
      <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
        <Typography variant="body2">{labels[state.status]}</Typography>
        <Typography component="time" variant="body2" dateTime={state.time}>
          {adminDateTimeFormatter({ timeZone: zone }).format(Date.parse(state.time))}
        </Typography>
        <Typography variant="body2" sx={{ color: 'var(--developer-accent)' }}>
          {fill(labels.speed, { speed: state.speed })}
        </Typography>
      </Stack>
      <Stack direction="row" flexWrap="wrap" gap={1}>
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
              startIcon={<Icon size={16} aria-hidden />}
              onClick={() => {
                onAction(action)
              }}
              sx={{
                color: 'var(--developer-accent)',
                borderColor: 'currentColor',
                '&.Mui-disabled': { borderStyle: 'dashed' },
              }}
            >
              {labels[action]}
            </Button>
          )
        })}
      </Stack>
    </DeveloperPanel>
  )
}
