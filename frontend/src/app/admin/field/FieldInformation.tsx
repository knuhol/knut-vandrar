import { Box, Stack, Typography } from '@mui/material'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { adminColor } from '@/admin/palette'

type FieldIconProps = { icon: LucideIcon; entity?: 'hike' | 'garmin' }

function InformationIcon({ icon: Icon, entity = 'hike' }: FieldIconProps) {
  return (
    <Box
      component={Icon}
      size={18}
      aria-hidden
      sx={{
        color: `var(--field-information-accent, ${adminColor('entity', entity)})`,
        flexShrink: 0,
      }}
    />
  )
}

export function FieldGroup({ separated, children }: { separated?: boolean; children: ReactNode }) {
  return (
    <Stack gap={1} sx={separated ? { borderTop: 1, borderColor: 'divider', pt: 1.5 } : undefined}>
      {children}
    </Stack>
  )
}

export function FieldMetrics({ children }: { children: ReactNode }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 5rem), 1fr))',
        gap: 1,
      }}
    >
      {children}
    </Box>
  )
}

export function FieldMetric({
  icon,
  entity,
  label,
  value,
}: FieldIconProps & { label: string; value: ReactNode }) {
  return (
    <Stack gap={0.25} minWidth={0}>
      <InformationIcon icon={icon} entity={entity} />
      <Typography component="dt" color="text.secondary" sx={{ order: 2, overflowWrap: 'anywhere' }}>
        {label}
      </Typography>
      <Typography component="dd" fontWeight={600} sx={{ m: 0, order: 1, overflowWrap: 'anywhere' }}>
        {value}
      </Typography>
    </Stack>
  )
}

export function FieldInformationRow({
  icon,
  entity,
  label,
  value,
  valueColor,
}: Partial<FieldIconProps> & { label: string; value?: ReactNode; valueColor?: string }) {
  return (
    <Stack direction="row" gap={1} alignItems="baseline">
      {icon && <InformationIcon icon={icon} entity={entity} />}
      <Typography color={value == null ? 'text.primary' : 'text.secondary'}>{label}</Typography>
      {value != null && (
        <Box
          sx={{
            ml: 'auto',
            minWidth: 0,
            textAlign: 'end',
            fontWeight: 600,
            color: valueColor,
            overflowWrap: 'anywhere',
          }}
        >
          {value}
        </Box>
      )}
    </Stack>
  )
}
