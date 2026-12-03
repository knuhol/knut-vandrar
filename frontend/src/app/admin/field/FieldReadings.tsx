import { Button, Chip, LinearProgress, Stack, Typography } from '@mui/material'
import { Footprints, RadioTower } from 'lucide-react'

import { Panel } from '../ui/EditorPanels'
import { EditorActionRow } from '../ui/EditorActions'
import { fieldDuration, fill, garminHref, minutesSince } from './fieldPresentation'
import type { OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

const labels = messages.field
const kilometres = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 })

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
}: {
  tracking: OngoingFieldHike['tracking']
  now: number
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
  return (
    <Panel title={labels.liveTracking} icon={RadioTower} entity="garmin">
      <Stack
        direction="row"
        gap={1}
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
      >
        <Typography variant="body2">{messages.garmin.lastPoint}</Typography>
        <Chip
          label={tracking.on ? labels.on : labels.off}
          color={tracking.on ? 'success' : 'default'}
          size="small"
          variant="outlined"
        />
      </Stack>
      <Typography
        variant="body2"
        color={
          tracking.on && freshnessLabel
            ? freshness === 'stale'
              ? 'error.light'
              : 'warning.light'
            : 'text.secondary'
        }
      >
        {age === undefined
          ? labels.noPoint
          : tracking.on
            ? fill(labels.pointInterval, { age, interval: tracking.interval_minutes })
            : fill(labels.pointAge, { duration: fieldDuration(age) })}
        {tracking.on && freshnessLabel && <> · {freshnessLabel}</>}
      </Typography>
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

export function FieldStageOverview({ stages }: { stages: FieldStages }) {
  const count = fill(labels.stageCount, { completed: stages.completed, total: stages.total })
  const distance = fill(labels.kilometres, {
    actual: stages.recorded_km == null ? labels.unknown : kilometres.format(stages.recorded_km),
    planned: kilometres.format(stages.planned_km),
  })
  return (
    <Panel title={labels.overview} icon={Footprints} entity="hike">
      <Stack direction="row" justifyContent="space-between" gap={1}>
        <Typography variant="body2" color="text.secondary">
          {labels.stages}
        </Typography>
        <Typography variant="body2">{count}</Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={(100 * stages.completed) / stages.total}
        aria-label={labels.stages}
        aria-valuetext={count}
      />
      <Stack direction="row" justifyContent="space-between" gap={1}>
        <Typography variant="body2" color="text.secondary">
          {labels.distance}
        </Typography>
        <Typography variant="body2">{distance}</Typography>
      </Stack>
      {stages.current && (
        <Stack direction="row" justifyContent="space-between" gap={1}>
          <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
            {labels.currentStage}
          </Typography>
          <Typography
            variant="body2"
            textAlign="right"
            sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
          >
            {stageDescription(stages.current)}
          </Typography>
        </Stack>
      )}
    </Panel>
  )
}
