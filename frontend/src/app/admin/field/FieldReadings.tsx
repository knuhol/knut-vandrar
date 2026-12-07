import { Box, Button, Chip, LinearProgress, Stack, Typography } from '@mui/material'
import { IconHourglass, IconBuildingBroadcastTower } from '@tabler/icons-react'

import { Panel } from '../ui/EditorPanels'
import { EditorActionRow } from '../ui/EditorActions'
import { FieldGroup, FieldInformationRow, FieldMetric, FieldMetrics } from './FieldInformation'
import {
  fieldDuration,
  type fieldHikingStatistics,
  fill,
  garminHref,
  minutesSince,
} from './fieldPresentation'
import { entityIcons } from '@/admin/entities'
import type { OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

const labels = messages.field
const kilometres = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })
const overviewAccent = 'var(--field-information-accent)'

type FieldStages = NonNullable<OngoingFieldHike['stages']>

function stageName({ start, end, name }: NonNullable<FieldStages['current']>) {
  return start && end ? `${start} – ${end}` : name || labels.unknown
}

export function LiveTracking({
  tracking,
  now,
  walkingSpeed,
  replay,
}: {
  tracking: OngoingFieldHike['tracking']
  now: number
  walkingSpeed?: string
  replay?: OngoingFieldHike['replay']
}) {
  const health = tracking.polling_health
  const status = {
    healthy: { label: labels.on, color: 'success' },
    waiting: { label: labels.waiting, color: 'default' },
    failed: { label: labels.failed, color: 'error' },
    stale: { label: labels.stale, color: 'warning' },
    idle: { label: labels.off, color: 'default' },
    unavailable: { label: labels.off, color: 'default' },
  } as const
  const display = replay
    ? { label: messages.developer[replay.status], color: 'default' as const }
    : status[health ?? 'unavailable']
  const diagnosis = {
    failed: tracking.poll_error || messages.garmin.pollFailed,
    stale: messages.garmin.pollStale,
    waiting: messages.garmin.pollWaiting,
    unavailable: messages.garmin.pollUnavailable,
  }
  const pollProblem =
    !replay && health && health in diagnosis
      ? diagnosis[health as keyof typeof diagnosis]
      : undefined
  const age = tracking.last_point ? minutesSince(tracking.last_point, now) : undefined
  const exactAge = tracking.last_point
    ? Math.max(0, (now - Date.parse(tracking.last_point)) / 60_000)
    : undefined
  const freshness = trackingPointFreshness(exactAge, tracking.interval_minutes)
  const freshnessLabel =
    freshness === 'overdue'
      ? messages.garmin.pointLate
      : freshness === 'stale'
        ? messages.garmin.pointStale
        : undefined
  const freshnessColor = freshnessLabel
    ? freshness === 'stale'
      ? 'error.light'
      : 'warning.light'
    : undefined
  const lastPoint =
    age === undefined
      ? labels.noPoint
      : replay || (health && health !== 'idle' && health !== 'unavailable')
        ? fill(labels.pointInterval, { age, interval: tracking.interval_minutes })
        : fill(labels.pointAge, { duration: fieldDuration(age) })

  return (
    <Panel title={labels.liveTracking} icon={IconBuildingBroadcastTower} entity="garmin">
      <FieldGroup>
        <FieldInformationRow
          label={labels.trackingStatus}
          value={
            <Chip label={display.label} color={display.color} size="small" variant="outlined" />
          }
        />
        <FieldInformationRow
          label={messages.garmin.lastPoint}
          value={freshnessLabel ? `${lastPoint} · ${freshnessLabel}` : lastPoint}
          valueColor={freshnessColor}
        />
        {walkingSpeed && <FieldInformationRow label={labels.walkingSpeed} value={walkingSpeed} />}
      </FieldGroup>
      {pollProblem && (
        <Typography variant="body2" color="text.secondary">
          {pollProblem}
        </Typography>
      )}
      {!replay && health !== 'healthy' && (
        <EditorActionRow inline>
          <Button variant="outlined" href={garminHref}>
            {labels.settings}
          </Button>
        </EditorActionRow>
      )}
    </Panel>
  )
}

export function FieldHikeOverview({
  stages,
  progress,
  statistics,
}: {
  stages?: OngoingFieldHike['stages']
  progress?: OngoingFieldHike['hiking_progress']
  statistics: ReturnType<typeof fieldHikingStatistics>
}) {
  const { averageProgress, estimate, elapsedTime } = statistics
  const completedKm =
    progress?.completed != null ? progress.completed / 1000 : (stages?.recorded_km ?? null)
  const distance = stages
    ? fill(labels.kilometres, {
        actual: completedKm == null ? labels.unknown : kilometres.format(completedKm),
        planned: kilometres.format(stages.planned_km),
      })
    : completedKm == null
      ? undefined
      : fill(labels.distanceKm, { distance: kilometres.format(completedKm) })
  const distanceProgress =
    stages && stages.planned_km > 0 && completedKm != null
      ? Math.min(100, Math.max(0, (completedKm / stages.planned_km) * 100))
      : undefined
  const currentStage = stages?.current
  const primary = Boolean(distance || elapsedTime)
  return (
    <Box
      sx={{
        '--field-information-accent': 'var(--mui-palette-success-main)',
        '& > .MuiPaper-root': {
          borderInlineStartColor: overviewAccent,
          bgcolor: `color-mix(in srgb, ${overviewAccent} 5%, var(--mui-palette-background-paper))`,
        },
        '& > .MuiPaper-root > :has(> h2)': { color: overviewAccent },
      }}
    >
      <Panel title={labels.overview} icon={entityIcons.hike} entity={null}>
        {primary && (
          <FieldGroup>
            {elapsedTime && <FieldInformationRow label={labels.elapsed} value={elapsedTime} />}
            {distance && <FieldInformationRow label={labels.distance} value={distance} />}
            {distanceProgress !== undefined && (
              <LinearProgress
                variant="determinate"
                value={distanceProgress}
                aria-label={labels.distanceProgress}
                aria-valuetext={distance}
                sx={{
                  height: '12px',
                  borderRadius: 1,
                  bgcolor: `color-mix(in srgb, ${overviewAccent} 22%, var(--mui-palette-background-paper))`,
                  '& .MuiLinearProgress-bar': { bgcolor: overviewAccent, borderRadius: 'inherit' },
                }}
              />
            )}
          </FieldGroup>
        )}
        {stages && currentStage && (
          <FieldGroup spaced={primary}>
            <Stack gap={0.25}>
              <Typography variant="body2" color="text.secondary">
                {fill(labels.stageOfTotal, { number: currentStage.ordinal, total: stages.total })}
              </Typography>
              <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
                {stageName(currentStage)}
              </Typography>
            </Stack>
          </FieldGroup>
        )}
        {(averageProgress || estimate) && (
          <FieldGroup
            separated={Boolean(currentStage) || (primary && distanceProgress === undefined)}
            spaced={primary}
          >
            <FieldMetrics>
              {averageProgress && (
                <FieldMetric
                  icon={entityIcons.hike}
                  label={labels.averageProgress}
                  value={averageProgress}
                />
              )}
              {estimate && (
                <FieldMetric
                  icon={IconHourglass}
                  label={labels.estimatedTimeLeft}
                  value={estimate.value}
                />
              )}
            </FieldMetrics>
          </FieldGroup>
        )}
        {!primary && !currentStage && !averageProgress && !estimate && (
          <Typography variant="body2" color="text.secondary">
            {labels.noHikingStatistics}
          </Typography>
        )}
      </Panel>
    </Box>
  )
}
