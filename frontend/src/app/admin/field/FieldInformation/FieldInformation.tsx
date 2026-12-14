import { Box, Stack, Typography } from '@mui/material'
import { type TablerIcon } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import styles from './FieldInformation.module.scss'

type FieldIconProps = { icon: TablerIcon; entity?: 'hike' | 'garmin' }

export function FieldIcon({
  icon: Icon,
  entity = 'hike',
  color,
}: FieldIconProps & { color?: 'inherit' }) {
  return (
    <Box
      component={Icon}
      size={18}
      stroke={2}
      aria-hidden
      className={styles.icon}
      data-entity={entity}
      data-inherit-color={color === 'inherit' || undefined}
    />
  )
}

export function FieldIconText({
  icon,
  entity,
  color,
  secondary,
  children,
}: FieldIconProps & { color?: 'inherit'; children: ReactNode; secondary?: string }) {
  return (
    <Box className={styles.iconText}>
      <FieldIcon icon={icon} entity={entity} color={color} />
      {children}
      {secondary && (
        <Typography variant="body2" color="text.secondary" className={styles.secondary}>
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
      className={styles.group}
      data-separated={separated || undefined}
      data-spaced={spaced || undefined}
    >
      {children}
    </Stack>
  )
}

export function FieldMetrics({ children }: { children: ReactNode }) {
  return (
    <Box component="dl" className={styles.metrics}>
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
    <Stack className={styles.metric}>
      <FieldIcon icon={icon} entity={entity} />
      <Typography
        component="dt"
        variant="body2"
        color="text.secondary"
        className={styles.metricLabel}
      >
        {label}
      </Typography>
      <Typography component="dd" className={styles.metricValue}>
        {value}
      </Typography>
    </Stack>
  )
}

export function FieldInformationRow({
  label,
  value,
  freshness,
}: {
  label: string
  value: ReactNode
  freshness?: 'stale' | 'overdue' | 'recent'
}) {
  return (
    <Stack direction="row" className={styles.informationRow}>
      <Typography color="text.secondary">{label}</Typography>
      <Box className={styles.value} data-freshness={freshness}>
        {value}
      </Box>
    </Stack>
  )
}
