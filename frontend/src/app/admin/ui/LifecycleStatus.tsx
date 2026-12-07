import { Box, Typography } from '@mui/material'
import {
  IconCalendarMonth,
  IconCircleCheck,
  IconCircleStop,
  IconNavigation,
} from '@tabler/icons-react'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

const statusIcons = {
  planned: IconCalendarMonth,
  ongoing: IconNavigation,
  completed: IconCircleCheck,
  aborted: IconCircleStop,
}
type Lifecycle = keyof typeof statusIcons
const statusLabels = (Object.keys(statusIcons) as Lifecycle[])
  .map((status) => messages.hikeWorkflow[status])
  .join('\n')

export function isLifecycleStatus(value: unknown): value is Lifecycle {
  return typeof value === 'string' && Object.hasOwn(statusIcons, value)
}

export function LifecycleStatus({
  status: value,
  presentation = 'metadata',
}: {
  status: unknown
  presentation?: 'metadata' | 'field'
}) {
  const status = isLifecycleStatus(value) ? value : undefined
  return (
    <Typography
      component="span"
      variant={presentation === 'field' ? 'body1' : 'listingMetadata'}
      sx={{
        display: 'inline-grid',
        gridTemplateColumns: '15px max-content',
        alignItems: 'center',
        columnGap: 0.5,
        color: status && adminColor('lifecycle', status),
      }}
    >
      {status && (
        <Box component={statusIcons[status]} size={15} aria-hidden sx={{ gridArea: '1 / 1' }} />
      )}
      {/* Measure every supported label in the rendered font without adding height or accessible text. */}
      <Box
        component="span"
        aria-hidden
        data-labels={statusLabels}
        sx={{
          gridArea: '1 / 2',
          height: 0,
          overflow: 'hidden',
          whiteSpace: 'pre',
          '&::after': { content: 'attr(data-labels)' },
        }}
      />
      {status && (
        <Box component="span" sx={{ gridArea: '1 / 2' }}>
          {messages.hikeWorkflow[status]}
        </Box>
      )}
    </Typography>
  )
}
