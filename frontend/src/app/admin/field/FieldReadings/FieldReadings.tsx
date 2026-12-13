import { Box, Button, Chip, LinearProgress, Stack, Typography } from '@mui/material'
import { IconHourglass, IconBuildingBroadcastTower } from '@tabler/icons-react'

import { Panel } from '../../ui/EditorPanels/EditorPanels'
import { EditorActionRow } from '../../ui/EditorActions/EditorActions'
import {
  FieldGroup,
  FieldInformationRow,
  FieldMetric,
  FieldMetrics,
} from '../FieldInformation/FieldInformation'
import {
  fieldDuration,
  type fieldHikingStatistics,
  fill,
  garminHref,
  minutesSince,
} from '../fieldPresentation'
import type { FieldSnapshot } from '../useFieldWorkspace'
import styles from './FieldReadings.module.scss'
import {
  pollingDetails,
  pollingInterval,
  pollingTime,
  pollNotice,
  relativeAge,
} from '@/admin/mapshare'
import { entityIcons } from '@/admin/entities'
import type { OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

const labels = messages.field
const kilometres = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })

type FieldStages = NonNullable<OngoingFieldHike['stages']>

function stageName(stage: NonNullable<FieldStages['current']>) {
  return stage.label
}

const status = {
  healthy: { label: labels.on, color: 'success' },
  waiting: { label: labels.waiting, color: 'default' },
  failed: { label: labels.failed, color: 'error' },
  stale: { label: labels.stale, color: 'warning' },
  idle: { label: labels.off, color: 'default' },
  unavailable: { label: labels.off, color: 'default' },
} as const

export function FieldPolling({
  polling,
  now,
}: {
  polling: NonNullable<FieldSnapshot['polling']>
  now: number
}) {
  if (polling.mode === 'idle') {
    return null
  }
  const { label, color } = status[polling.health]
  const elapsed = Math.max(0, Math.floor((now - polling.readAt) / 1000))
  const age = (seconds: number | null) => (seconds === null ? '—' : relativeAge(seconds + elapsed))

  return (
    <FieldGroup separated>
      {polling.mode === 'armed' && (
        <FieldInformationRow
          label={labels.trackingStatus}
          value={<Chip label={label} color={color} size="small" variant="outlined" />}
        />
      )}
      <FieldInformationRow
        label={messages.garmin.lastAttempt}
        value={age(polling.attempt_age_seconds)}
      />
      <FieldInformationRow
        label={messages.garmin.lastSuccess}
        value={age(polling.success_age_seconds)}
      />
      {pollingDetails(polling).map((row) => (
        <FieldInformationRow key={row.label} label={row.label} value={row.value} />
      ))}
      <FieldInformationRow
        label={messages.garmin.pollInterval}
        value={pollingInterval(polling.interval_seconds)}
      />
    </FieldGroup>
  )
}

export function LiveTracking({
  tracking,
  polling,
  now,
  walkingSpeed,
  replay,
}: {
  tracking: OngoingFieldHike['tracking']
  polling?: FieldSnapshot['polling']
  now: number
  walkingSpeed?: string
  replay?: OngoingFieldHike['replay']
}) {
  const health = tracking.polling_health

  const display = replay
    ? { label: messages.developer[replay.status], color: 'default' as const }
    : status[health ?? 'unavailable']
  const pollProblem = !replay && health && pollNotice(health, tracking.poll_error)
  const pointNow = polling && !replay ? pollingTime(polling.as_of, polling.readAt, now) : now
  const age = tracking.last_point ? minutesSince(tracking.last_point, pointNow) : undefined
  const exactAge = tracking.last_point
    ? Math.max(0, (pointNow - Date.parse(tracking.last_point)) / 60_000)
    : undefined
  const freshness = trackingPointFreshness(exactAge, tracking.interval_minutes)

  let freshnessLabel
  if (freshness === 'overdue') {
    freshnessLabel = messages.garmin.pointLate
  } else if (freshness === 'stale') {
    freshnessLabel = messages.garmin.pointStale
  }

  let lastPoint
  if (age === undefined) {
    lastPoint = labels.noPoint
  } else if (replay || (health && health !== 'idle' && health !== 'unavailable')) {
    lastPoint = fill(labels.pointInterval, { age, interval: tracking.interval_minutes })
  } else {
    lastPoint = fill(labels.pointAge, { duration: fieldDuration(age) })
  }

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
          freshness={freshness}
        />
        {walkingSpeed && <FieldInformationRow label={labels.walkingSpeed} value={walkingSpeed} />}
      </FieldGroup>
      {!replay && polling && <FieldPolling polling={polling} now={now} />}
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

  let distance
  if (stages) {
    distance = fill(labels.kilometres, {
      actual: completedKm == null ? labels.unknown : kilometres.format(completedKm),
      planned: kilometres.format(stages.planned_km),
    })
  } else if (completedKm == null) {
    distance = undefined
  } else {
    distance = fill(labels.distanceKm, { distance: kilometres.format(completedKm) })
  }

  const distanceProgress =
    stages && stages.planned_km > 0 && completedKm != null
      ? Math.min(100, Math.max(0, (completedKm / stages.planned_km) * 100))
      : undefined
  const currentStage = stages?.current
  const primary = Boolean(distance || elapsedTime)

  return (
    <Box className={styles.overview}>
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
                className={styles.distanceProgress}
              />
            )}
          </FieldGroup>
        )}
        {stages && currentStage && (
          <FieldGroup spaced={primary}>
            <Stack className={styles.stage}>
              <Typography variant="body2" color="text.secondary">
                {fill(labels.stageOfTotal, { number: currentStage.ordinal, total: stages.total })}
              </Typography>
              <Typography className={styles.stageName}>{stageName(currentStage)}</Typography>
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
