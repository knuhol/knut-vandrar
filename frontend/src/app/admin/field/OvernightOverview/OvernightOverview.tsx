import type { ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import {
  IconCalendarMonth,
  IconCircleCheck,
  IconClock,
  IconListCheck,
  IconLogin,
  IconLogout,
  IconTent,
} from '@tabler/icons-react'

import { AccommodationOption } from '../../ui/AccommodationOption/AccommodationOption'
import { Panel } from '../../ui/EditorPanels/EditorPanels'
import {
  FieldGroup,
  FieldIconText,
  FieldMetric,
  FieldMetrics,
} from '../FieldInformation/FieldInformation'
import {
  fieldDate,
  fieldDuration,
  fill,
  minutesSince,
  relativeNightDate,
} from '../fieldPresentation'
import styles from './OvernightOverview.module.scss'
import { hikeLocalTime } from '@/admin/dateTime'
import type { FieldNight, OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'

const labels = messages.field

export function NightTimes({
  night,
  timeZone,
  now,
  separated,
}: {
  night: FieldNight
  timeZone: string
  now: number
  separated?: boolean
}) {
  const arrival = night.arrival_at
  const departure = night.departure_at
  const formatter = fieldDate(timeZone)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' })

  let date
  if (
    arrival &&
    departure &&
    hikeLocalTime(arrival, timeZone).slice(0, 10) !==
      hikeLocalTime(departure, timeZone).slice(0, 10)
  ) {
    date = formatter.formatRange(Date.parse(arrival), Date.parse(departure))
  } else if (arrival || departure) {
    date = formatter.format(Date.parse(arrival || departure || ''))
  } else {
    date = fieldDate('UTC').format(Date.parse(night.date))
  }

  const duration =
    arrival && (departure || night.ongoing)
      ? fieldDuration(minutesSince(arrival, departure ? Date.parse(departure) : now))
      : labels.unknown

  return (
    <FieldGroup spaced separated={separated}>
      <FieldIconText
        icon={IconCalendarMonth}
        secondary={arrival ? relativeNightDate(arrival, now, timeZone) : undefined}
      >
        <Typography>{date}</Typography>
      </FieldIconText>
      <FieldMetrics>
        <FieldMetric
          icon={IconLogin}
          label={labels.arrival}
          value={arrival ? time.format(Date.parse(arrival)) : labels.unknown}
        />
        {(!night.ongoing || departure) && (
          <FieldMetric
            icon={IconLogout}
            label={labels.departure}
            value={departure ? time.format(Date.parse(departure)) : labels.unknown}
          />
        )}
        <FieldMetric icon={IconClock} label={labels.duration} value={duration} />
      </FieldMetrics>
      {night.ongoing && (
        <Typography variant="body2" color="text.secondary">
          {labels.ongoingStay}
        </Typography>
      )}
    </FieldGroup>
  )
}

export function OvernightOverview({
  hike,
  now,
  headingBadge,
  reportAction,
}: {
  hike: OngoingFieldHike
  now: number
  headingBadge?: ReactNode
  reportAction: ReactNode
}) {
  const last = hike.last_night
  return (
    <Panel title={labels.overnights} headingBadge={headingBadge} icon={IconTent} entity="hike">
      <Box className={styles.reviewed}>
        <FieldIconText icon={IconCircleCheck} color="inherit">
          <Typography>{labels.allReviewed}</Typography>
        </FieldIconText>
      </Box>
      <FieldMetrics>
        <FieldMetric
          icon={IconListCheck}
          label={labels.recordedNights}
          value={hike.recorded_nights}
        />
        {!last?.ongoing && (
          <FieldMetric
            icon={IconClock}
            label={labels.sinceDeparture}
            value={
              hike.last_departure_at
                ? fieldDuration(minutesSince(hike.last_departure_at, now))
                : labels.unknown
            }
          />
        )}
      </FieldMetrics>
      {last ? (
        <>
          <FieldGroup separated>
            <Typography component="h3" variant="subtitle1">
              {last.number === null
                ? labels.unnumberedNight
                : fill(labels.night, { number: last.number })}
            </Typography>
          </FieldGroup>
          <NightTimes night={last} timeZone={hike.time_zone} now={now} />
          <FieldGroup spaced>
            <AccommodationOption value={last.accommodation_type} label={last.name ?? undefined} />
          </FieldGroup>
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {labels.noNights}
        </Typography>
      )}
      {reportAction}
    </Panel>
  )
}
