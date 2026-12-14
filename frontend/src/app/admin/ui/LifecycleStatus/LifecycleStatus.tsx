import { Box, Typography } from '@mui/material'
import {
  IconCalendarMonth,
  IconCircleCheck,
  IconCircleStop,
  IconNavigation,
} from '@tabler/icons-react'
import styles from './LifecycleStatus.module.scss'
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
      className={styles.status}
      style={{ '--admin-lifecycle-color': status ? adminColor('lifecycle', status) : undefined }}
    >
      {status && (
        <Box component={statusIcons[status]} size={15} aria-hidden className={styles.icon} />
      )}
      {/* Measure every supported label in the rendered font without adding height or accessible text. */}
      <Box
        component="span"
        aria-hidden
        data-labels={statusLabels}
        className={styles.reservedLabel}
      />
      {status && (
        <Box component="span" className={styles.label}>
          {messages.hikeWorkflow[status]}
        </Box>
      )}
    </Typography>
  )
}
