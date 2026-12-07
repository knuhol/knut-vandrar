import { Box, Stack, Typography } from '@mui/material'
import { type TablerIcon } from '@tabler/icons-react'
import type { ReactNode } from 'react'

import { adminColor } from '@/admin/palette'

type FieldIconProps = { icon: TablerIcon; entity?: 'hike' | 'garmin' }

export function FieldIcon({
  icon: Icon,
  entity = 'hike',
  color,
}: FieldIconProps & { color?: string }) {
  return (
    <Box
      component={Icon}
      size={18}
      stroke={2}
      aria-hidden
      sx={{
        color: color ?? `var(--field-information-accent, ${adminColor('entity', entity)})`,
        flexShrink: 0,
      }}
    />
  )
}

export function FieldIconText({
  icon,
  entity,
  color,
  secondary,
  children,
}: FieldIconProps & { color?: string; children: ReactNode; secondary?: string }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        alignItems: 'center',
        columnGap: 1,
        minWidth: 0,
      }}
    >
      <FieldIcon icon={icon} entity={entity} color={color} />
      {children}
      {secondary && (
        <Typography variant="body2" color="text.secondary" sx={{ gridColumn: 2 }}>
          {secondary}
        </Typography>
      )}
    </Box>
  )
}

export function FieldGroup({
  separated,
  spaced,
  children,
}: {
  separated?: boolean
  spaced?: boolean
  children: ReactNode
}) {
  return (
    <Stack
      gap={1}
      sx={{
        pt: separated || spaced ? 1.5 : undefined,
        ...(separated && { borderTop: 1, borderColor: 'divider' }),
      }}
    >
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
      <FieldIcon icon={icon} entity={entity} />
      <Typography
        component="dt"
        variant="body2"
        color="text.secondary"
        sx={{ order: 2, overflowWrap: 'anywhere' }}
      >
        {label}
      </Typography>
      <Typography component="dd" fontWeight={600} sx={{ m: 0, order: 1, overflowWrap: 'anywhere' }}>
        {value}
      </Typography>
    </Stack>
  )
}

export function FieldInformationRow({
  label,
  value,
  valueColor,
}: {
  label: string
  value: ReactNode
  valueColor?: string
}) {
  return (
    <Stack direction="row" gap={1} alignItems="center">
      <Typography color="text.secondary">{label}</Typography>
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
    </Stack>
  )
}
