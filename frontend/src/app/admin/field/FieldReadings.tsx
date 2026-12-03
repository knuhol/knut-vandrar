import { Box, Button, Chip, LinearProgress, Stack, Typography } from '@mui/material'
import { Clock, Footprints, Gauge, Hourglass, RadioTower } from 'lucide-react'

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
import type { OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

const labels = messages.field
const kilometres = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 })
const overviewAccent = 'var(--field-information-accent)'

type FieldStages = NonNullable<OngoingFieldHike['stages']>

function stageDescription({ start, end, number, name }: NonNullable<FieldStages['current']>) {
  const stageNumber = number && fill(labels.stage, { number })
  if (start && end) {
    return [`${start} – ${end}`, stageNumber].filter(Boolean).join(' · ')
  }
  if (name && name.split(/[^\p{L}\p{N}]+/u).includes(number)) {
    return name
  }
  return [name, stageNumber].filter(Boolean).join(' · ') || labels.unknown
}

export function LiveTracking({
  tracking,
  now,
  walkingSpeed,
}: {
  tracking: OngoingFieldHike['tracking']
  now: number
  walkingSpeed?: string
}) {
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
  const freshnessColor =
    tracking.on && freshnessLabel
      ? freshness === 'stale'
        ? 'error.light'
        : 'warning.light'
      : undefined
  const lastPoint =
    age === undefined
      ? labels.noPoint
      : tracking.on
        ? fill(labels.pointInterval, { age, interval: tracking.interval_minutes })
        : fill(labels.pointAge, { duration: fieldDuration(age) })

  return (
    <Panel title={labels.liveTracking} icon={RadioTower} entity="garmin">
      <FieldGroup>
        <FieldInformationRow
          label={labels.trackingStatus}
          value={
            <Chip
              label={tracking.on ? labels.on : labels.off}
              color={tracking.on ? 'success' : 'default'}
              size="small"
              variant="outlined"
            />
          }
        />
        <FieldInformationRow
          icon={Clock}
          entity="garmin"
          label={messages.garmin.lastPoint}
          value={freshnessLabel && tracking.on ? `${lastPoint} · ${freshnessLabel}` : lastPoint}
          valueColor={freshnessColor}
        />
        {walkingSpeed && (
          <FieldInformationRow
            icon={Gauge}
            entity="garmin"
            label={labels.walkingSpeed}
            value={walkingSpeed}
          />
        )}
      </FieldGroup>
      {!tracking.on && (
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
  const recorded = stages
    ? stages.recorded_km
    : progress?.completed == null
      ? null
      : progress.completed / 1000
  const distance = stages
    ? fill(labels.kilometres, {
        actual: recorded == null ? labels.unknown : kilometres.format(recorded),
        planned: kilometres.format(stages.planned_km),
      })
    : recorded == null
      ? undefined
      : fill(labels.distanceKm, { distance: kilometres.format(recorded) })
  const stageCount =
    stages && stages.total > 0
      ? fill(labels.stageCount, { completed: stages.completed, total: stages.total })
      : undefined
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
      <Panel title={labels.overview} icon={Footprints} entity={null}>
        {primary && (
          <FieldGroup>
            {distance && <FieldInformationRow label={labels.distance} value={distance} />}
            {elapsedTime && <FieldInformationRow label={labels.elapsed} value={elapsedTime} />}
          </FieldGroup>
        )}
        {stages && stageCount && (
          <FieldGroup separated={primary}>
            <FieldInformationRow label={labels.stages} value={stageCount} />
            <LinearProgress
              variant="determinate"
              value={(100 * stages.completed) / stages.total}
              aria-label={labels.stages}
              aria-valuetext={stageCount}
              sx={{
                height: '12px',
                borderRadius: 1,
                bgcolor: `color-mix(in srgb, ${overviewAccent} 22%, var(--mui-palette-background-paper))`,
                '& .MuiLinearProgress-bar': { bgcolor: overviewAccent, borderRadius: 'inherit' },
              }}
            />
            {stages.current && (
              <Stack gap={0.25}>
                <Typography color="text.secondary">{labels.currentStage}</Typography>
                <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
                  {stageDescription(stages.current)}
                </Typography>
              </Stack>
            )}
          </FieldGroup>
        )}
        {(averageProgress || estimate) && (
          <FieldGroup separated={primary || Boolean(stageCount)}>
            <FieldMetrics>
              {averageProgress && (
                <FieldMetric
                  icon={Footprints}
                  label={labels.averageProgress}
                  value={averageProgress}
                />
              )}
              {estimate && (
                <FieldMetric
                  icon={Hourglass}
                  label={labels.estimatedTimeLeft}
                  value={estimate.value}
                />
              )}
            </FieldMetrics>
          </FieldGroup>
        )}
        {!primary && !stageCount && !averageProgress && !estimate && (
          <Typography color="text.secondary">{labels.noHikingStatistics}</Typography>
        )}
      </Panel>
    </Box>
  )
}
