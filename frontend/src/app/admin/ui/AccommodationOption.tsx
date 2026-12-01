import { Stack } from '@mui/material'

import messages from '@/admin/messages/en.json'
import type { OvernightStay } from '@/api/tracking'
import { accommodationType } from '@/hiking/presentation'
import { accommodationIcons } from '@/icons/accommodation'

const labels: Record<OvernightStay['accommodation_type'], string> = messages.overnightTypes

export function AccommodationOption({
  value,
  label,
  iconOnly,
}: {
  value: string
  label?: string
  iconOnly?: boolean
}) {
  const { Icon } = accommodationIcons[accommodationType(value)]
  const name = Object.hasOwn(labels, value) ? labels[value as keyof typeof labels] : value

  return (
    <Stack
      role={iconOnly ? 'img' : undefined}
      aria-label={iconOnly ? name : undefined}
      component="span"
      display="inline-flex"
      direction="row"
      alignItems="center"
      gap={1}
    >
      <Icon aria-hidden="true" size="1em" />
      {!iconOnly && (label || name)}
    </Stack>
  )
}
