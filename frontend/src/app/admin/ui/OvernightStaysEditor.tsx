'use client'

import { useEffect, useState, type SyntheticEvent } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { AccommodationOption } from './AccommodationOption'
import { DateTimeField } from './DateTimeField'
import { EditorSection } from './EditorSection'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { overnightEditor } from '@/admin/resources'
import type { OvernightPoi, OvernightStay, OvernightStayWrite } from '@/api/tracking'

type Draft = Omit<OvernightStayWrite, 'latitude' | 'longitude' | 'overnight_dates'> & {
  latitude: string
  longitude: string
  firstDate: string
  nights: string
}

function draftFor(stay?: OvernightStay): Draft {
  return {
    name: stay?.name ?? '',
    accommodation_type: stay?.accommodation_type ?? 'tent',
    latitude: stay ? String(stay.latitude) : '',
    longitude: stay ? String(stay.longitude) : '',
    firstDate: stay?.overnight_dates.at(0) ?? stay?.provisional_date ?? '',
    nights: String(Math.max(1, (stay?.night_count ?? 0) + Number(Boolean(stay?.provisional_date)))),
    arrival_at: stay?.arrival_at ?? null,
    departure_at: stay?.departure_at ?? null,
  }
}

export function OvernightStaysEditor({
  hikeId,
  onDirtyChange,
  onRecorded,
}: {
  hikeId: string
  onDirtyChange: (dirty: boolean) => void
  onRecorded: () => void
}) {
  const path = overnightEditor.path(hikeId)
  const [countKnown, setCountKnown] = useState(false)
  const [stays, setStays] = useState<OvernightStay[]>([])
  const [selection, setSelection] = useState<OvernightStay | null>()
  const [draft, setDraft] = useState<Draft>(draftFor)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [poiRequest, setPoiRequest] = useState<{ id: string }>()
  const [pois, setPois] = useState<OvernightPoi[]>()
  const [poiError, setPoiError] = useState(false)
  const baseline = draftFor(selection ?? undefined)
  const dirty = selection !== undefined && JSON.stringify(draft) !== JSON.stringify(baseline)

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await api(`${path}/review`)
        if (active) {
          setStays(result as OvernightStay[])
          setCountKnown(true)
        }
      } catch {
        if (active) {
          setError(messages.loadFailed)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path])

  useEffect(() => {
    if (!poiRequest) {
      return
    }
    const { id } = poiRequest
    let active = true
    async function load() {
      try {
        const result = await api(`${path}/${id}/nearby-pois`)
        if (active) {
          setPois(result as OvernightPoi[])
        }
      } catch {
        if (active) {
          setPoiError(true)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, poiRequest])

  function resetSelection(stay: OvernightStay | null | undefined) {
    setSelection(stay)
    setPoiRequest(undefined)
    setPois(undefined)
    setPoiError(false)
    setDraft(draftFor(stay ?? undefined))
    setError('')
  }

  function select(stay: OvernightStay | null | undefined) {
    if (!dirty || window.confirm(messages.discardUnsavedChanges)) {
      resetSelection(stay)
    }
  }

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }))
  }

  async function save(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    const { firstDate, nights, latitude, longitude, ...details } = draft
    const first = new Date(firstDate)
    const dates = Array.from({ length: Number(nights) }, (_, offset) => {
      const day = new Date(first)
      day.setUTCDate(first.getUTCDate() + offset)
      return day.toISOString().slice(0, 10)
    })
    const payload: OvernightStayWrite = {
      ...details,
      name: details.name?.trim() || null,
      latitude: Number(latitude),
      longitude: Number(longitude),
      overnight_dates: dates,
    }
    setBusy(true)
    setError('')
    try {
      const id = selection?.id
      const result = (await api(
        id ? `${path}/${id}` : path,
        id ? 'PUT' : 'POST',
        payload,
      )) as OvernightStay
      setStays((previous) => [...previous.filter((stay) => stay.id !== result.id), result])
      resetSelection(result)
      onRecorded()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.overnightSaveError)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!selection?.id || !window.confirm(messages.overnightDeleteConfirmation)) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const id = selection.id
      await api(`${path}/${id}`, 'DELETE')
      setStays((previous) => previous.filter((stay) => stay.id !== id))
      resetSelection(undefined)
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.deleteFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorSection
      sectionId="overnight-stays"
      title={messages.overnightStays}
      {...(countKnown ? hikeCountState('overnights', stays.length) : { progress: 'unknown' })}
      dirty={dirty}
      canFillFromImport
    >
      <Stack spacing={2}>
        {error && <Alert severity="error">{error}</Alert>}
        {countKnown && stays.length === 0 && <Typography>{messages.overnightEmpty}</Typography>}
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button
            variant="outlined"
            disabled={busy}
            onClick={() => {
              select(null)
            }}
          >
            {messages.overnightAdd}
          </Button>
          {[...stays]
            .sort((a, b) =>
              (a.overnight_dates.at(0) ?? a.provisional_date ?? '').localeCompare(
                b.overnight_dates.at(0) ?? b.provisional_date ?? '',
              ),
            )
            .map((stay) => (
              <Button
                key={stay.id}
                variant={selection?.id === stay.id ? 'contained' : 'outlined'}
                disabled={busy}
                onClick={() => {
                  select(stay)
                }}
              >
                {stay.overnight_dates.at(0) ?? stay.provisional_date} ·{' '}
                <AccommodationOption
                  value={stay.accommodation_type}
                  label={stay.name ?? undefined}
                />
                {stay.provisional_date ? ` · ${messages.overnightPresumed}` : ''}
              </Button>
            ))}
        </Stack>
        {selection !== undefined && (
          <Stack
            component="form"
            spacing={2}
            onSubmit={(event) => {
              void save(event)
            }}
          >
            {selection && selection.location_status !== 'land' && (
              <Alert severity="warning">
                {selection.location_status === 'water'
                  ? messages.overnightLocationWater
                  : messages.overnightLocationUnverified}
              </Alert>
            )}
            {selection?.id && (
              <Stack spacing={1}>
                <Button
                  type="button"
                  variant="outlined"
                  disabled={busy || (Boolean(poiRequest) && !pois && !poiError)}
                  onClick={() => {
                    if (selection.id) {
                      setPois(undefined)
                      setPoiError(false)
                      setPoiRequest({ id: selection.id })
                    }
                  }}
                >
                  {messages.overnightFindPois}
                </Button>
                {poiError && <Alert severity="warning">{messages.overnightPoiLoadFailed}</Alert>}
                {pois?.length === 0 && <Typography>{messages.overnightNoPois}</Typography>}
                {pois?.map((poi) => (
                  <Stack
                    key={JSON.stringify([
                      poi.latitude,
                      poi.longitude,
                      poi.name,
                      poi.accommodation_type,
                    ])}
                    direction="row"
                    gap={1}
                    flexWrap="wrap"
                    alignItems="center"
                  >
                    <Typography>
                      {poi.name && `${poi.name} · `}
                      <AccommodationOption value={poi.accommodation_type} /> ·{' '}
                      {messages.overnightPoiDistance.replace(
                        '{distance}',
                        String(Math.round(poi.distance_metres)),
                      )}
                      {poi.location_status !== 'land' && (
                        <>
                          {' '}
                          ·{' '}
                          {poi.location_status === 'water'
                            ? messages.overnightPoiWater
                            : messages.overnightPoiUnverified}
                        </>
                      )}
                    </Typography>
                    <Button
                      type="button"
                      variant="outlined"
                      disabled={busy || poi.location_status !== 'land'}
                      onClick={() => {
                        setDraft((previous) => ({
                          ...previous,
                          latitude: String(poi.latitude),
                          longitude: String(poi.longitude),
                          accommodation_type: poi.accommodation_type,
                          name: poi.name ?? previous.name,
                        }))
                      }}
                    >
                      {messages.overnightSnap}
                    </Button>
                  </Stack>
                ))}
              </Stack>
            )}
            <TextField
              label={messages.overnightName}
              value={draft.name ?? ''}
              slotProps={{ htmlInput: { maxLength: overnightEditor.nameLength } }}
              onChange={(event) => {
                change('name', event.target.value)
              }}
            />
            <TextField
              select
              label={messages.overnightKind}
              value={draft.accommodation_type}
              onChange={(event) => {
                change('accommodation_type', event.target.value as Draft['accommodation_type'])
              }}
            >
              {overnightEditor.types.map((value) => (
                <MenuItem key={value} value={value}>
                  <AccommodationOption value={value} />
                </MenuItem>
              ))}
            </TextField>
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
              {(['latitude', 'longitude'] as const).map((field) => (
                <TextField
                  key={field}
                  label={
                    field === 'latitude' ? messages.overnightLatitude : messages.overnightLongitude
                  }
                  type="number"
                  required
                  value={draft[field]}
                  slotProps={{ htmlInput: { ...overnightEditor.bounds[field], step: 'any' } }}
                  onChange={(event) => {
                    change(field, event.target.value)
                  }}
                />
              ))}
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
              <TextField
                type="date"
                label={messages.overnightFirstDate}
                required
                value={draft.firstDate}
                slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) => {
                  change('firstDate', event.target.value)
                }}
              />
              <TextField
                type="number"
                label={messages.overnightCount}
                required
                value={draft.nights}
                slotProps={{ htmlInput: { min: 1, max: overnightEditor.maxDates } }}
                onChange={(event) => {
                  change('nights', event.target.value)
                }}
              />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
              <DateTimeField
                key={`arrival-${baseline.arrival_at ?? ''}`}
                label={messages.overnightArrival}
                value={draft.arrival_at ?? null}
                required={false}
                onChange={(value) => {
                  change('arrival_at', value)
                }}
              />
              <DateTimeField
                key={`departure-${baseline.departure_at ?? ''}`}
                label={messages.overnightDeparture}
                value={draft.departure_at ?? null}
                required={false}
                onChange={(value) => {
                  change('departure_at', value)
                }}
              />
            </Stack>
            <Stack direction="row" gap={1} flexWrap="wrap">
              <Button type="submit" disabled={busy || (!dirty && !selection?.provisional_date)}>
                {selection?.provisional_date ? messages.overnightConfirm : messages.save}
              </Button>
              {selection?.id && (
                <Button
                  color="error"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => {
                    void remove()
                  }}
                >
                  {messages.overnightDelete}
                </Button>
              )}
            </Stack>
          </Stack>
        )}
      </Stack>
    </EditorSection>
  )
}
