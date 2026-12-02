import { Box, Tooltip, type Theme } from '@mui/material'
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

// The comparison grid supplies visible row and column headings. Keep each input labelled.
export const comparisonFieldLabelSx = {
  '& .MuiInputLabel-root': { position: 'absolute', clipPath: 'inset(50%)', width: 1, height: 1 },
} as const

const comparisonIconWidth = 14
const comparisonGap = 0.75

export function hikeComparisonInset(theme: Theme) {
  return `calc(${String(comparisonIconWidth)}px + ${theme.spacing(comparisonGap)})`
}

// Comparison rows share their text label. Keep each field's indicator in its own column.
export function HikeAutomationComparisonCell({
  section,
  field,
  fieldLabel,
  children,
}: {
  section: Section
  field?: string
  fieldLabel: string
  children: React.ReactNode
}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0,1fr)',
        alignItems: 'start',
        gap: comparisonGap,
        minWidth: 0,
      }}
    >
      <Box
        sx={{ width: comparisonIconWidth, minHeight: 40, display: 'flex', alignItems: 'center' }}
      >
        {field && (
          <HikeAutomationIndicator section={section} field={field} fieldLabel={fieldLabel} />
        )}
      </Box>
      {children}
    </Box>
  )
}
