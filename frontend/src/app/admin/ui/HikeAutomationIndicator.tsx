import { Box, Tooltip } from '@mui/material'
import { WandSparkles } from 'lucide-react'
import { canPopulateHikeField } from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'

type Section = Parameters<typeof canPopulateHikeField>[0]

export function HikeAutomationIndicator({
  section,
  field,
  fieldLabel,
}: {
  section: Section
  field: string
  fieldLabel?: string
}) {
  if (!canPopulateHikeField(section, field)) {
    return null
  }
  const description = messages.hikeEditor.automaticPopulation
  return (
    <Tooltip title={description}>
      <Box
        component="span"
        role="img"
        tabIndex={0}
        aria-label={fieldLabel ? fieldLabel + ' · ' + description : description}
        data-hike-automation={field}
        sx={{ display: 'inline-flex', color: 'info.main', flexShrink: 0, verticalAlign: 'middle' }}
      >
        <WandSparkles size={14} aria-hidden />
      </Box>
    </Tooltip>
  )
}
