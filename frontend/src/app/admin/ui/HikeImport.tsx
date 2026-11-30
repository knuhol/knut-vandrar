'use client'

import { useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { ReferenceField } from './ReferenceField'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import messages from '@/admin/messages/en.json'
import { api } from '@/admin/client'
import { record, text, type Json } from '@/admin/resources'

const labels = messages.hikeImport
type Role = 'planning' | 'recorded' | 'mapshare'
type Entry = { file: File; preview: Record<string, Json>; role: Role }

function encodeArchive(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      resolve(text(reader.result).split(',', 2)[1])
    })
    reader.addEventListener('error', () => {
      reject(reader.error ?? new Error(messages.unableToLoadOptions))
    })
    reader.readAsDataURL(file)
  })
}

export function HikeImport({
  id,
  onSaved,
  disabled = false,
  planningAllowed = true,
  firstAssignment = false,
}: {
  disabled?: boolean
  planningAllowed?: boolean
  firstAssignment?: boolean
  id?: string
  onSaved: (id: string) => Promise<void>
}) {
  const [useRecording, setUseRecording] = useState(false)
  const requestId = useRef<string | null>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const offerRecording =
    firstAssignment &&
    entries.some((entry) => entry.role === 'recorded') &&
    !entries.some((entry) => entry.role === 'planning')
  const [title, setTitle] = useState('')
  const [timeZone, setTimeZone] = useState<string | null>(null)
  const [status, setStatus] = useState('planned')
  const [locationName, setLocationName] = useState('')
  const [location, setLocation] = useState<Json>(null)
  const [mode, setMode] = useState<'stageless' | 'collection'>('stageless')
  const [locationMode, setLocationMode] = useState<'existing' | 'area'>('existing')
  const [routes, setRoutes] = useState<{ id: string; label: string }[]>([])
  const [trailTimeZones, setTrailTimeZones] = useState<string[]>([])
  const [collection, setCollection] = useState<Json>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const uploadedTimeZones = entries.flatMap(({ preview }) =>
    Array.isArray(preview.time_zones) ? preview.time_zones.map((zone) => text(zone)) : [],
  )
  const timeZones = [...new Set([...trailTimeZones, ...uploadedTimeZones])].sort()
  const suggestedTimeZone = timeZones.length === 1 ? timeZones[0] : ''
  const locationReady = locationMode === 'area' ? Boolean(locationName.trim()) : Boolean(location)
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }
  async function previewTrail(collectionId: Json, routeIds: string[]) {
    setTrailTimeZones([])
    if (!id && collectionId) {
      const result = record(
        await api('hike-imports/preview-trail', 'POST', {
          collection_id: collectionId,
          route_ids: routeIds,
        }),
      )
      if (Array.isArray(result.time_zones)) {
        setTrailTimeZones(result.time_zones.map((zone) => text(zone)))
      }
    }
  }
  async function analyse(file: File, role: Role) {
    const archive = file.name.toLowerCase().endsWith('.zip')
    const preview = record(
      await api(`hike-imports/preview?role=${role}&archive=${String(archive)}`, 'POST', file),
    )
    setEntries((previous) => [
      ...previous.filter(
        (entry) => entry.role !== role || (role === 'recorded' && entry.file.name !== file.name),
      ),
      { file, preview, role },
    ])
    if (!title) {
      setTitle(text(preview.title))
    }
  }

  async function save() {
    requestId.current ??= crypto.randomUUID()
    const files = await Promise.all(
      entries.map(async ({ file, role }) => {
        const archive = file.name.toLowerCase().endsWith('.zip')
        return {
          role,
          name: file.name,
          archive,
          content: archive ? await encodeArchive(file) : await file.text(),
        }
      }),
    )
    const result = record(
      await api(id ? `hike-imports/${id}/sources` : 'hike-imports', 'POST', {
        title,
        status,
        files,
        use_recorded_route: offerRecording && !collection && useRecording,
        time_zone: id ? null : timeZone?.trim() || null,
        request_id: requestId.current,
        collection_id: collection,
        route_ids: routes.map((route) => route.id),
        location_id: location,
        location_name: !id && locationMode === 'area' ? locationName.trim() : '',
      }),
    )
    setEntries([])
    await onSaved(text(result.id))
  }
  function sourceFields(selectedRoles: readonly Role[]) {
    return selectedRoles.map((role) => {
      const selected = entries.filter((item) => item.role === role)
      return (
        <Stack key={role} spacing={1}>
          <TextField
            type="file"
            label={labels[role]}
            disabled={busy}
            helperText={role === 'mapshare' ? undefined : labels.zipHelp}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: {
                multiple: role === 'recorded',
                accept: role === 'mapshare' ? '.kml' : '.gpx,.zip',
              },
            }}
            onChange={(event) => {
              const input = event.target as HTMLInputElement
              const files = [...(input.files ?? [])]
              input.value = ''
              if (files.length > 0) {
                void run(async () => {
                  for (const file of files) {
                    await analyse(file, role)
                  }
                })
              }
            }}
          />
          {selected.map((entry) => {
            const preview = entry.preview
            const filenames = Array.isArray(preview.filenames) ? preview.filenames : []
            return (
              <Stack key={entry.file.name}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Typography>
                    {entry.file.name}
                    {filenames.length > 0 &&
                      ` · ${String(filenames.length)} ${labels.archiveFiles}`}
                    {typeof preview.distance_km === 'number' &&
                      ` · ${String(Math.round(preview.distance_km))} ${labels.km}`}
                    {typeof preview.ascent_m === 'number' &&
                      ` · ↑ ${String(Math.round(preview.ascent_m))} ${labels.metres}`}
                  </Typography>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setEntries(entries.filter((item) => item !== entry))
                    }}
                  >
                    {labels.remove}
                  </Button>
                </Stack>
                {filenames.length > 0 && (
                  <Box component="details">
                    <summary>{labels.reviewOrder}</summary>
                    <ol>
                      {filenames.map((name) => (
                        <li key={text(name)}>{text(name)}</li>
                      ))}
                    </ol>
                  </Box>
                )}
                {preview.timestamp_order_conflict === true && (
                  <Alert severity="warning">{labels.timestampOrderConflict}</Alert>
                )}
              </Stack>
            )
          })}
        </Stack>
      )
    })
  }

  const routeMode = (
    <>
      {planningAllowed && (
        <TextField
          select
          label={labels.routeMode}
          value={mode}
          disabled={busy}
          onChange={(event) => {
            setMode(event.target.value === 'collection' ? 'collection' : 'stageless')
            setEntries(entries.filter((entry) => entry.role !== 'planning'))
            setCollection(null)
            setRoutes([])
            setTrailTimeZones([])
          }}
        >
          <MenuItem value="stageless">{labels.stageless}</MenuItem>
          <MenuItem value="collection">{labels.existingCollection}</MenuItem>
        </TextField>
      )}
    </>
  )
  const locationFields = (
    <>
      {planningAllowed && (
        <>
          {!id && (
            <TextField
              select
              label={labels.locationMode}
              value={locationMode}
              disabled={busy}
              onChange={(event) => {
                setLocationMode(event.target.value === 'area' ? 'area' : 'existing')
                setLocation(null)
                setCollection(null)
                setTrailTimeZones([])
                setRoutes([])
              }}
            >
              <MenuItem value="existing">{labels.existingLocation}</MenuItem>
              <MenuItem value="area">{labels.createArea}</MenuItem>
            </TextField>
          )}
          {locationMode === 'area' ? (
            <TextField
              label={labels.areaName}
              required={!id}
              value={locationName}
              onChange={(event) => {
                setLocationName(event.target.value)
              }}
            />
          ) : (
            <ReferenceField
              resource="locations"
              value={location}
              required={!id}
              label={labels.existingLocation}
              onChange={(value) => {
                setLocation(value)
                setCollection(null)
                setTrailTimeZones([])
                setRoutes([])
              }}
            />
          )}
        </>
      )}
    </>
  )
  const collectionFields = planningAllowed && (
    <>
      {mode === 'collection' && !id && !locationReady && (
        <Typography color="text.secondary">{messages.hikeWorkflow.chooseLocationFirst}</Typography>
      )}
      {mode === 'collection' && (id || locationReady) && (
        <ReferenceField
          key={text(location)}
          resource="track-collections"
          filters={location ? { location_id: text(location) } : { unattached: 'true' }}
          value={collection}
          required
          label={labels.collection}
          helperText={locationMode === 'area' ? labels.unattachedCollectionHelp : undefined}
          onChange={(value) => {
            setCollection(value)
            setRoutes([])
            void run(() => previewTrail(value, []))
          }}
          optionLabel={(item) => text(record(item).name)}
        />
      )}
      {collection && (
        <Stack spacing={1}>
          <ReferenceField
            key={text(collection)}
            resource={`track-collections/${text(collection)}/routes`}
            value={null}
            required={false}
            label={labels.chooseFiles}
            optionLabel={(item) => text(record(item).name)}
            onChange={(value, label) => {
              if (value && !routes.some((route) => route.id === value)) {
                const next = [...routes, { id: text(value), label: label || text(value) }]
                setRoutes(next)
                void run(() =>
                  previewTrail(
                    collection,
                    next.map((route) => route.id),
                  ),
                )
              }
            }}
          />
          {routes.map((route) => (
            <Button
              key={route.id}
              onClick={() => {
                const next = routes.filter((selected) => selected.id !== route.id)
                setRoutes(next)
                void run(() =>
                  previewTrail(
                    collection,
                    next.map((item) => item.id),
                  ),
                )
              }}
            >
              {labels.remove} {route.label}
            </Button>
          ))}
        </Stack>
      )}
    </>
  )
  const details = (
    <>
      <TextField
        label={labels.title}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value)
        }}
      />
      <TextField
        select
        label={labels.status}
        value={status}
        onChange={(event) => {
          setStatus(event.target.value)
        }}
      >
        <MenuItem value="planned">{labels.planned}</MenuItem>
        <MenuItem value="completed">{labels.completed}</MenuItem>
      </TextField>
      {locationFields}
    </>
  )
  const actions = (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      <Button
        disabled={
          disabled ||
          busy ||
          (mode === 'collection' && !collection) ||
          (mode === 'stageless' && !id && !entries.some((entry) => entry.role !== 'mapshare')) ||
          (!collection && entries.length === 0) ||
          (!id && (locationMode === 'area' ? !locationName.trim() : !location))
        }
        onClick={() => {
          void run(save)
        }}
      >
        {id ? labels.add : labels.create}
      </Button>
    </Stack>
  )
  const planningFiles = planningAllowed && mode === 'stageless' ? sourceFields(['planning']) : null
  const recordedFiles = sourceFields(['recorded', 'mapshare'])
  if (id) {
    return (
      <Stack spacing={2}>
        {routeMode}
        {locationFields}
        {collectionFields}
        {planningFiles}
        {recordedFiles}
        {offerRecording && !collection && (
          <FormControlLabel
            control={
              <Checkbox
                checked={useRecording}
                onChange={(event) => {
                  setUseRecording(event.target.checked)
                }}
              />
            }
            label={messages.recordedPlanningRoute}
          />
        )}
        {actions}
      </Stack>
    )
  }

  const workflow = messages.hikeWorkflow
  const displayedTimeZone = timeZone ?? suggestedTimeZone
  const routeReady =
    mode === 'collection' ? Boolean(collection) : entries.some(({ role }) => role !== 'mapshare')
  const routeSummary =
    mode === 'collection'
      ? collection
        ? workflow.routeSelected
        : labels.existingCollection
      : entries.find(({ role }) => role === 'planning' || role === 'recorded')?.file.name
  const recordedSummary = entries
    .filter(({ role }) => role !== 'planning')
    .map(({ file }) => file.name)
    .join(' · ')
  return (
    <EditorSections numbered initialSection="hike-details">
      <EditorSection
        sectionId="hike-details"
        title={workflow.details}
        progress={locationReady ? 'ready' : 'incomplete'}
        summary={[
          title,
          locationMode === 'area' ? locationName.trim() : location ? workflow.locationSelected : '',
          status === 'planned' ? labels.planned : labels.completed,
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <Stack spacing={2}>{details}</Stack>
      </EditorSection>
      <EditorSection
        title={workflow.route}
        progress={routeReady && displayedTimeZone.trim() ? 'ready' : 'incomplete'}
        summary={[routeSummary, displayedTimeZone].filter(Boolean).join(' · ')}
      >
        <Stack spacing={2}>
          {routeMode}
          {collectionFields}
          {planningFiles}
          <TextField
            label={labels.timeZone}
            value={displayedTimeZone}
            helperText={
              timeZones.length > 1
                ? `${labels.multipleTimeZones} ${timeZones.join(', ')}`
                : suggestedTimeZone
                  ? labels.suggestedTimeZone
                  : labels.chooseTimeZone
            }
            onChange={(event) => {
              setTimeZone(event.target.value)
            }}
          />
        </Stack>
      </EditorSection>
      <EditorSection
        title={workflow.recordedSources}
        progress={recordedSummary ? 'ready' : 'optional'}
        summary={recordedSummary || workflow.noRecordedSources}
      >
        <Stack spacing={2}>{recordedFiles}</Stack>
      </EditorSection>
      {actions}
    </EditorSections>
  )
}
