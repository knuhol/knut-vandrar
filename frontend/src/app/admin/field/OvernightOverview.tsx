import { Box, Stack, Typography } from '@mui/material'
import { CircleCheck, Tent } from 'lucide-react'

import { AccommodationOption } from '../ui/AccommodationOption'
import { Panel } from '../ui/EditorPanels'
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
    <Stack gap={0.75}>
      <Typography variant="body2">{date}</Typography>
      <Box component="dl" sx={{ m: 0, display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        <NightDatum label={labels.arrival}>
          {arrival ? time.format(Date.parse(arrival)) : labels.unknown}
        </NightDatum>
        {(!night.ongoing || departure) && (
          <NightDatum label={labels.departure}>
            {departure ? time.format(Date.parse(departure)) : labels.unknown}
          </NightDatum>
        )}
        <NightDatum label={labels.duration}>
          {duration}
          {night.ongoing && <> · {labels.ongoingStay}</>}
        </NightDatum>
      </Box>
    </Stack>
  )
}

function NightDatum({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box>
      <Typography component="dt" variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0 }}>
        {children}
      </Typography>
    </Box>
  )
}

export function OvernightOverview({ hike, now }: { hike: OngoingFieldHike; now: number }) {
  const last = hike.last_night
  const awaitingDeparture = hike.attention.some((night) => night.confirmed && night.ongoing)
  return (
    <Panel title={labels.overnights} icon={Tent} entity="hike">
      {awaitingDeparture ? (
        <Typography variant="body2" color="text.secondary">
          {labels.reviewAfterDeparture}
        </Typography>
      ) : (
        <Stack
          direction="row"
          alignItems="center"
          gap={0.75}
          sx={{ color: adminColor('readiness', 'ready') }}
        >
          <CircleCheck size={17} aria-hidden />
          <Typography variant="body2">{labels.allReviewed}</Typography>
        </Stack>
      )}
      <Stack direction="row" gap={3} flexWrap="wrap">
        <Box>
          <Typography variant="h6">{hike.recorded_nights}</Typography>
          <Typography variant="body2" color="text.secondary">
            {labels.recordedNights}
          </Typography>
        </Box>
        <Box>
          <Typography variant="h6">
            {hike.last_departure_at
              ? fieldDuration(minutesSince(hike.last_departure_at, now))
              : labels.unknown}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {labels.sinceDeparture}
          </Typography>
        </Box>
      </Stack>
      {last ? (
        <Stack gap={0.75} sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
          <Typography variant="subtitle2">{fill(labels.night, { number: last.number })}</Typography>
          <Typography variant="body2" component="div">
            <AccommodationOption value={last.accommodation_type} label={last.name ?? undefined} />
          </Typography>
          <NightTimes night={last} timeZone={hike.time_zone} now={now} />
        </Stack>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {labels.noNights}
        </Typography>
      )}
    </Panel>
  )
}
