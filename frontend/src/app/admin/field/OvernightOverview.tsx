import { Stack, Typography } from '@mui/material'
import { CalendarDays, CircleCheck, Clock, ListChecks, LogIn, LogOut, Tent } from 'lucide-react'

import { AccommodationOption } from '../ui/AccommodationOption'
import { Panel } from '../ui/EditorPanels'
import { FieldGroup, FieldInformationRow, FieldMetric, FieldMetrics } from './FieldInformation'
import { fieldDate, fieldDuration, fill, minutesSince } from './fieldPresentation'
import { hikeLocalTime } from '@/admin/dateTime'
import type { FieldNight, OngoingFieldHike } from '@/admin/field'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

const labels = messages.field

export function NightTimes({
  night,
  timeZone,
  now,
}: {
  night: FieldNight
  timeZone: string
  now: number
}) {
  const arrival = night.arrival_at
  const departure = night.departure_at
  const formatter = fieldDate(timeZone)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' })
  const date =
    arrival &&
    departure &&
    hikeLocalTime(arrival, timeZone).slice(0, 10) !==
      hikeLocalTime(departure, timeZone).slice(0, 10)
      ? formatter.formatRange(Date.parse(arrival), Date.parse(departure))
      : arrival || departure
        ? formatter.format(Date.parse(arrival || departure || ''))
        : fieldDate('UTC').format(Date.parse(night.date))
  const duration =
    arrival && (departure || night.ongoing)
      ? fieldDuration(minutesSince(arrival, departure ? Date.parse(departure) : now))
      : labels.unknown

  return (
    <FieldGroup separated>
      <FieldInformationRow icon={CalendarDays} label={date} />
      <FieldMetrics>
        <FieldMetric
          icon={LogIn}
          label={labels.arrival}
          value={arrival ? time.format(Date.parse(arrival)) : labels.unknown}
        />
        {(!night.ongoing || departure) && (
          <FieldMetric
            icon={LogOut}
            label={labels.departure}
            value={departure ? time.format(Date.parse(departure)) : labels.unknown}
          />
        )}
        <FieldMetric icon={Clock} label={labels.duration} value={duration} />
      </FieldMetrics>
      {night.ongoing && <Typography color="text.secondary">{labels.ongoingStay}</Typography>}
    </FieldGroup>
  )
}

export function OvernightOverview({ hike, now }: { hike: OngoingFieldHike; now: number }) {
  const last = hike.last_night
  return (
    <Panel title={labels.overnights} icon={Tent} entity="hike">
      <Stack
        direction="row"
        alignItems="center"
        gap={0.75}
        sx={{ color: adminColor('readiness', 'ready') }}
      >
        <CircleCheck size={17} aria-hidden />
        <Typography variant="body2">{labels.allReviewed}</Typography>
      </Stack>
      <FieldMetrics>
        <FieldMetric icon={ListChecks} label={labels.recordedNights} value={hike.recorded_nights} />
        <FieldMetric
          icon={Clock}
          label={labels.sinceDeparture}
          value={
            hike.last_departure_at
              ? fieldDuration(minutesSince(hike.last_departure_at, now))
              : labels.unknown
          }
        />
      </FieldMetrics>
      {last ? (
        <>
          <FieldGroup separated>
            <Typography component="h3" fontWeight={600}>
              {fill(labels.night, { number: last.number })}
            </Typography>
          </FieldGroup>
          <NightTimes night={last} timeZone={hike.time_zone} now={now} />
          <FieldGroup separated>
            <AccommodationOption value={last.accommodation_type} label={last.name ?? undefined} />
          </FieldGroup>
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {labels.noNights}
        </Typography>
      )}
    </Panel>
  )
}
