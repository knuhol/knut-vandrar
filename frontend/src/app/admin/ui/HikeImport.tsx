'use client'

import { useRef, useState, useEffect } from 'react'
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
import { Clock, Satellite, Footprints, Waypoints } from 'lucide-react'
import { EditorFieldRow } from './EditorFieldRow'
import { EditorFieldset } from './EditorFieldset'
import { EntityIcon } from './EntityList/DirectoryParts'
import { Panel } from './EditorPanels'
import { OperationStatus } from './PersistenceControls'
import { ReferenceField } from './ReferenceField'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import messages from '@/admin/messages/en.json'
import { api, ApiError } from '@/admin/client'
import { record, text, type Json } from '@/admin/resources'

const labels = messages.hikeImport
type Role = 'planning' | 'recorded' | 'mapshare'
type TemplateMode = 'none' | 'stageless' | 'collection'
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
  onDirtyChange,
  revision,
  onStale,
  onWriteChange,
  onSaved,
  refreshingImport = false,
  disabled = false,
}: {
  revision?: string
  onStale?: () => void
  onWriteChange?: (started: boolean) => void
  onDirtyChange?: (dirty: boolean) => void
  disabled?: boolean
  id?: string
  onSaved: (id: string) => void | Promise<void>
  refreshingImport?: boolean
}) {
  const requestId = useRef<string | null>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [title, setTitle] = useState('')
  const [titleSource, setTitleSource] = useState<Role>()
  const [timeZone, setTimeZone] = useState<string | null>(null)
  const [status, setStatus] = useState('planned')
  const [locationName, setLocationName] = useState('')
  const [location, setLocation] = useState<Json>(null)
  const collectionLocation = text(location)
  const [mode, setMode] = useState<TemplateMode>('stageless')
  const [locationMode, setLocationMode] = useState<'existing' | 'area'>('existing')
  const [routes, setRoutes] = useState<{ id: string; label: string }[]>([])
  const [trailTimeZones, setTrailTimeZones] = useState<string[]>([])
  const [collection, setCollection] = useState<Json>(null)
  const [operation, setOperation] = useState(messages.persistence.processing)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = Boolean(
    entries.length > 0 ||
    title ||
    timeZone ||
    locationName ||
    location ||
    collection ||
    routes.length > 0 ||
    status !== 'planned' ||
    mode !== 'stageless' ||
    locationMode !== 'existing',
  )
  useEffect(() => {
    onDirtyChange?.(changed || (!onWriteChange && busy))
    return () => {
      onDirtyChange?.(false)
    }
  }, [changed, busy, onDirtyChange, onWriteChange])
  useEffect(() => {
    if (!busy) {
      return
    }
    onWriteChange?.(true)
    return () => onWriteChange?.(false)
  }, [busy, onWriteChange])
  const uploadedTimeZones = entries.flatMap(({ preview }) =>
    Array.isArray(preview.time_zones) ? preview.time_zones.map((zone) => text(zone)) : [],
  )
  const timeZones = [...new Set([...trailTimeZones, ...uploadedTimeZones])].sort()
  const suggestedTimeZone = timeZones.length === 1 ? timeZones[0] : ''
  const locationReady = locationMode === 'area' ? Boolean(locationName.trim()) : Boolean(location)
  async function run(action: () => Promise<void>, label = messages.persistence.processing) {
    setOperation(label)
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error_) {
      if (
        error_ instanceof Error &&
        'status' in error_ &&
        error_ instanceof ApiError &&
        error_.status === 412
      ) {
        onStale?.()
      }
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }
  async function previewTrail(collectionId: Json, routeIds: string[]) {
    setTrailTimeZones([])
    if (collectionId) {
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
    if (!id && !title && preview.title) {
      setTitleSource(role)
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
      await api(
        id
          ? `hike-imports/${id}/sources${revision ? '?expected=' + encodeURIComponent(revision) : ''}`
          : 'hike-imports',
        'POST',
        {
          title,
          status,
          files,
          time_zone: id ? null : timeZone?.trim() || null,
          request_id: requestId.current,
          collection_id: collection,
          route_ids: routes.map((route) => route.id),
          location_id: location,
          location_name: !id && locationMode === 'area' ? locationName.trim() : '',
        },
      ),
    )
    requestId.current = null
    setEntries([])
    setTitle('')
    setTimeZone(null)
    setLocation(null)
    setLocationName('')
    setCollection(null)
    setRoutes([])
    setLocationMode('existing')
    setStatus('planned')
    setMode('stageless')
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
            helperText={labels.sourceHelp[role]}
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
          {role === 'recorded' && !id && (
            <EditorFieldRow controlOnly>
              <FormControlLabel
                disabled
                control={<Checkbox checked={false} edge="start" />}
                label={
                  <Stack component="span" direction="row" gap={0.75} alignItems="center">
                    <EntityIcon entity="trackCollection" />
                    {messages.recordedPlanningRoute}
                  </Stack>
                }
              />
            </EditorFieldRow>
          )}
          {selected.map((entry) => {
            const preview = entry.preview
            const filenames = Array.isArray(preview.filenames) ? preview.filenames : []
            const archiveParts =
              filenames.length === 1
                ? labels.archivePart
                : labels.archiveParts.replace('{count}', String(filenames.length))
            return (
              <Stack key={entry.file.name}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Typography>
                    {entry.file.name}
                    {filenames.length > 0 && ` · ${archiveParts}`}
                    {typeof preview.distance_km === 'number' &&
                      ` · ${String(Math.round(preview.distance_km))} ${labels.km}`}
                    {typeof preview.ascent_m === 'number' &&
                      ` · ↑ ${String(Math.round(preview.ascent_m))} ${labels.metres}`}
                  </Typography>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      const remaining = entries.filter((item) => item !== entry)
                      setEntries(remaining)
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

  function resetCollection() {
    setCollection(null)
    setRoutes([])
    setTrailTimeZones([])
  }

  function changeTemplateMode(nextMode: TemplateMode) {
    setMode(nextMode)
    setEntries((previous) => previous.filter((entry) => entry.role !== 'planning'))
    resetCollection()
  }

  const routeMode = (
    <TextField
      select
      label={labels.routeMode}
      value={mode}
      disabled={busy}
      onChange={(event) => {
        changeTemplateMode(event.target.value as TemplateMode)
      }}
    >
      <MenuItem value="none">{labels.noTemplate}</MenuItem>
      <MenuItem value="stageless">{labels.stageless}</MenuItem>
      <MenuItem value="collection">{labels.existingCollection}</MenuItem>
    </TextField>
  )
  const locationFields = (
    <>
      <TextField
        select
        label={labels.locationMode}
        value={locationMode}
        disabled={busy}
        onChange={(event) => {
          setLocationMode(event.target.value === 'area' ? 'area' : 'existing')
          setLocation(null)
          resetCollection()
        }}
      >
        <MenuItem value="existing">{labels.existingLocation}</MenuItem>
        <MenuItem value="area">{labels.createArea}</MenuItem>
      </TextField>
      {locationMode === 'area' ? (
        <TextField
          label={labels.areaName}
          required
          value={locationName}
          onChange={(event) => {
            setLocationName(event.target.value)
          }}
        />
      ) : (
        <ReferenceField
          resource="locations"
          value={location}
          required
          label={labels.existingLocation}
          onChange={(value) => {
            setLocation(value)
            resetCollection()
          }}
        />
      )}
    </>
  )
  const collectionFields = mode === 'collection' && (
    <>
      {locationReady ? (
        <ReferenceField
          key={collectionLocation}
          resource="track-collections"
          filters={
            collectionLocation ? { location_id: collectionLocation } : { unattached: 'true' }
          }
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
      ) : (
        <Typography color="text.secondary">{messages.hikeWorkflow.chooseLocationFirst}</Typography>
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
        helperText={
          titleSource && messages.editor.prefilledTitle.replace('{source}', labels[titleSource])
        }
        value={title}
        onChange={(event) => {
          setTitleSource(undefined)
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
      {(busy || refreshingImport) && (
        <OperationStatus
          label={refreshingImport ? messages.hikeImport.refreshingPrefilled : operation}
        />
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {!busy &&
        !refreshingImport &&
        (disabled ||
          (!collection && entries.length === 0) ||
          (!id && !locationReady) ||
          (mode === 'collection' && !collection)) && (
          <Typography variant="caption" color="text.secondary">
            {disabled ? messages.persistence.saveFirst : messages.persistence.chooseImport}
          </Typography>
        )}
      <Button
        variant="contained"
        disabled={
          disabled ||
          busy ||
          (mode === 'collection' && !collection) ||
          (!id && !collection && !entries.some((entry) => entry.role !== 'mapshare')) ||
          (!collection && entries.length === 0) ||
          (!id && !locationReady)
        }
        onClick={() => {
          void run(save, id ? messages.hikeImport.applyingSources : messages.persistence.importing)
        }}
      >
        {id ? labels.add : labels.create}
      </Button>
    </Stack>
  )
  const planningFiles = mode === 'stageless' ? sourceFields(['planning']) : null
  const recordedPanels = (
    <>
      <Panel
        rows
        formWidth="wide"
        title={labels.actualRoute}
        icon={Footprints}
        dirty={id ? entries.some(({ role }) => role === 'recorded') : undefined}
      >
        {sourceFields(['recorded'])}
      </Panel>
      <Panel
        rows
        formWidth="wide"
        title={messages.garmin.title}
        icon={Satellite}
        entity="garmin"
        dirty={id ? entries.some(({ role }) => role === 'mapshare') : undefined}
      >
        {sourceFields(['mapshare'])}
      </Panel>
    </>
  )
  if (id) {
    return (
      <Stack spacing={2}>
        {disabled && <Alert severity="info">{messages.persistence.saveFirst}</Alert>}
        <EditorFieldset disabled={disabled} spacing={2}>
          {recordedPanels}
          {actions}
        </EditorFieldset>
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
      : entries.find(({ role }) => role === 'planning')?.file.name || labels.noTemplate
  const recordedSummary = entries
    .filter(({ role }) => role !== 'planning')
    .map(({ file }) => file.name)
    .join(' · ')
  return (
    <Box sx={{}}>
      <EditorSections linked numbered initialSection="hike-details">
        <EditorSection
          sectionId="hike-details"
          title={workflow.details}
          progress={locationReady ? 'ready' : 'incomplete'}
          summary={[
            title,
            locationMode === 'area'
              ? locationName.trim()
              : location
                ? workflow.locationSelected
                : '',
            status === 'planned' ? labels.planned : labels.completed,
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <Panel rows formWidth="wide">
            {details}
          </Panel>
        </EditorSection>
        <EditorSection
          sectionId="route"
          title={workflow.route}
          progress={routeReady && displayedTimeZone.trim() ? 'ready' : 'incomplete'}
          summary={[routeSummary, displayedTimeZone].filter(Boolean).join(' · ')}
        >
          <Stack gap={1.5}>
            <Panel
              rows
              formWidth="wide"
              title={labels.collection}
              icon={Waypoints}
              entity="trackCollection"
            >
              {routeMode}
              {collectionFields}
              {planningFiles}
            </Panel>
            <Panel rows formWidth="medium" title={labels.timeZone} icon={Clock}>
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
            </Panel>
          </Stack>
        </EditorSection>
        <EditorSection
          sectionId="recorded-sources"
          title={workflow.recordedSources}
          progress={recordedSummary ? 'ready' : 'optional'}
          summary={recordedSummary || workflow.noRecordedSources}
        >
          <Stack gap={1.5}>{recordedPanels}</Stack>
        </EditorSection>
        {actions}
      </EditorSections>
    </Box>
  )
}
