'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { EditorActionRow } from './EditorActions'
import { EditorFieldRow } from './EditorFieldRow'
import { Panel, PanelStack } from './EditorPanels'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { OperationStatus, PersistenceControls } from './PersistenceControls'
import { ReferenceField } from './ReferenceField'
import { emptyRouteScope, RouteScope, templateStages } from './RouteScope'
import { UploadButton } from './UploadButton'
import { useEditorRead } from './useEditorRead'
import { encodeRouteFile } from '@/admin/routeUploads'
import { record, text, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'
import { api, ApiError } from '@/admin/client'

const labels = messages.hikeImport
type Role = 'planning' | 'recorded' | 'mapshare'
type TemplateMode = 'none' | 'existing' | 'custom' | 'recorded'

function displayChoice(item: Json) {
  const row = record(item)
  return row.published === false
    ? labels.draftLabel.replace('{name}', text(row.name))
    : text(row.name)
}

function FileRow({
  source,
  file,
  onChange,
  disabled,
}: {
  source: Role
  file?: File
  onChange: (file?: File) => void
  disabled: boolean
}) {
  const read = useCallback(
    async (signal: AbortSignal) =>
      file
        ? record(
            await api(
              `hike-imports/preview/${source}`,
              'POST',
              await encodeRouteFile(file),
              signal,
            ),
          )
        : undefined,
    [file, source],
  )
  const preview = useEditorRead(file ? read : undefined)
  const previewTitle = text(preview.data?.title)
  const first = text(preview.data?.first)
  const last = text(preview.data?.last)
  return (
    <Stack gap={0.5}>
      <UploadButton
        label={labels[source]}
        help={labels.sourceHelp[source]}
        accept={source === 'mapshare' ? '.kml' : '.gpx,.zip'}
        disabled={disabled}
        onFiles={([file]) => {
          onChange(file)
        }}
      />
      {file && (
        <Stack direction="row" gap={1} alignItems="center">
          <Typography variant="body2">
            {file.name}
            {typeof preview.data?.point_count === 'number' &&
              ' · ' + labels.previewPoints.replace('{count}', String(preview.data.point_count))}
          </Typography>
          <Button
            size="small"
            disabled={disabled}
            onClick={() => {
              onChange()
            }}
          >
            {labels.remove}
          </Button>
        </Stack>
      )}
      {previewTitle && <Typography variant="body2">{previewTitle}</Typography>}
      {first && (
        <Typography variant="body2" color="text.secondary">
          <time dateTime={first}>{first}</time>
          {last && last !== first && (
            <>
              {' '}
              → <time dateTime={last}>{last}</time>
            </>
          )}
        </Typography>
      )}
      {preview.error && <Alert severity="error">{preview.error}</Alert>}
    </Stack>
  )
}

type ImportProps = {
  onDirtyChange?: (dirty: boolean) => void
  onSaved: (id: string) => void | Promise<void>
  id?: string
  revision?: string
  ongoing?: boolean
  onStale?: () => void
  onWriteChange?: (started: boolean) => void
  refreshingImport?: boolean
  disabled?: boolean
}

export function HikeImport({ id, ...props }: ImportProps) {
  return id ? <HikeDatasets {...props} id={id} /> : <CreateHike {...props} />
}

function CreateHike({ onSaved, onDirtyChange }: ImportProps) {
  const [workflow, setWorkflow] = useState<'plan' | 'past'>('plan')
  const [location, setLocation] = useState<Json>(null)
  const [terminal, setTerminal] = useState('completed')
  const [mode, setMode] = useState<TemplateMode>('none')
  const [template, setTemplate] = useState<Json>(null)
  const [files, setFiles] = useState<Partial<Record<Role, File>>>({})
  const [scope, setScope] = useState(emptyRouteScope)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [issues, setIssues] = useState<Record<string, string>>({})
  const request = useRef<string | null>(null)
  const changed = Boolean(location || mode !== 'none' || Object.values(files).some(Boolean))
  const locationId = text(location)
  const readTemplates = useCallback(
    async (signal: AbortSignal) =>
      record(
        await api(
          'track-collections?location_id=' + encodeURIComponent(locationId),
          'GET',
          undefined,
          signal,
        ),
      ),
    [locationId],
  )
  const choices = useEditorRead(mode === 'existing' && locationId ? readTemplates : undefined)
  const items = Array.isArray(choices.data?.items) ? choices.data.items : []
  const templateId = text(template) || (choices.data?.total === 1 ? text(record(items[0]).id) : '')
  const readTemplate = useCallback(
    async (signal: AbortSignal) =>
      record(
        await api('track-collections/' + encodeURIComponent(templateId), 'GET', undefined, signal),
      ),
    [templateId],
  )
  const route = useEditorRead(mode === 'existing' && templateId ? readTemplate : undefined)

  useEffect(() => {
    onDirtyChange?.(changed || busy)
    return () => onDirtyChange?.(false)
  }, [busy, changed, onDirtyChange])

  async function create() {
    const problem = !location
      ? { location_id: messages.persistence.required }
      : mode === 'existing' && !templateId
        ? { template: messages.persistence.required }
        : mode === 'custom' && !files.planning
          ? { planning: messages.persistence.required }
          : mode === 'recorded' && !files.recorded
            ? { recorded: messages.persistence.required }
            : mode !== 'none' && !scope.direction
              ? { route_direction: messages.routeScope.required }
              : {}
    setIssues(problem as Record<string, string>)
    if (Object.keys(problem).length > 0) {
      return
    }
    setBusy(true)
    setFailure('')
    try {
      request.current ??= crypto.randomUUID()
      const recorded =
        workflow === 'past' && files.recorded ? await encodeRouteFile(files.recorded) : null
      const mapshare =
        workflow === 'past' && files.mapshare ? await encodeRouteFile(files.mapshare) : null
      const selection =
        mode === 'none'
          ? null
          : {
              mode,
              ...scope,
              template_id: mode === 'existing' ? templateId : null,
              planning:
                mode === 'custom' && files.planning ? await encodeRouteFile(files.planning) : null,
            }
      const result = record(
        await api('hike-imports', 'POST', {
          request_id: request.current,
          location_id: location,
          status: workflow === 'plan' ? 'planned' : terminal,
          template: selection,
          recorded,
          mapshare,
        }),
      )
      onDirtyChange?.(false)
      await onSaved(text(result.id))
    } catch (error) {
      if (error instanceof ApiError) {
        setIssues(
          Object.fromEntries(error.issues.map((issue) => [issue.path.join('.'), issue.message])),
        )
      }
      setFailure(error instanceof Error ? error.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorSections
      numbered
      initialSection="required"
      structure={[
        { id: 'required', title: labels.required, progress: locationId ? 'ready' : 'missing' },
        { id: 'preparation', title: labels.optional, progress: 'optional' },
      ]}
    >
      <EditorActionRow>
        {(['plan', 'past'] as const).map((option) => (
          <Button
            key={option}
            variant={workflow === option ? 'contained' : 'outlined'}
            disabled={busy}
            onClick={() => {
              request.current = null
              setWorkflow(option)
              if (option === 'plan' && mode === 'recorded') {
                setMode('none')
                setScope(emptyRouteScope)
              }
            }}
          >
            {labels[option]}
          </Button>
        ))}
      </EditorActionRow>
      <EditorSection sectionId="required" title={labels.required}>
        <Panel formWidth="wide">
          <EditorFieldRow>
            <ReferenceField
              resource="locations"
              label={labels.locationMode}
              value={location}
              optionLabel={displayChoice}
              required
              disabled={busy}
              error={Boolean(issues.location_id)}
              helperText={
                issues.location_id || (!locationId && labels.locationMissing) || undefined
              }
              onChange={(value) => {
                request.current = null
                setLocation(value)
                setTemplate(null)
                setScope(emptyRouteScope)
              }}
            />
          </EditorFieldRow>
          {workflow === 'past' && (
            <EditorFieldRow>
              <TextField
                select
                label={labels.status}
                required
                value={terminal}
                disabled={busy}
                onChange={(event) => {
                  request.current = null
                  setTerminal(event.target.value)
                }}
              >
                <MenuItem value="completed">{messages.hikeWorkflow.completed}</MenuItem>
                <MenuItem value="aborted">{messages.hikeWorkflow.aborted}</MenuItem>
              </TextField>
            </EditorFieldRow>
          )}
        </Panel>
      </EditorSection>
      <EditorSection sectionId="preparation" title={labels.optional} progress="optional">
        <PanelStack>
          <Panel formWidth="wide">
            <EditorFieldRow>
              <TextField
                select
                label={labels.routeMode}
                value={mode}
                disabled={busy}
                onChange={(event) => {
                  request.current = null
                  setMode(event.target.value as TemplateMode)
                  setTemplate(null)
                  setScope(emptyRouteScope)
                }}
              >
                <MenuItem value="none">{labels.noTemplate}</MenuItem>
                <MenuItem value="existing">{labels.existingCollection}</MenuItem>
                <MenuItem value="custom">{labels.stageless}</MenuItem>
                {workflow === 'past' && <MenuItem value="recorded">{labels.derive}</MenuItem>}
              </TextField>
            </EditorFieldRow>
            {mode === 'existing' && (
              <EditorFieldRow>
                <ReferenceField
                  key={locationId}
                  resource="track-collections"
                  filters={{ location_id: locationId }}
                  value={templateId || null}
                  selectedName={items.length === 1 ? displayChoice(items[0]) : undefined}
                  required
                  label={labels.collection}
                  resolveSelected
                  disabled={!locationId || busy}
                  optionLabel={displayChoice}
                  error={Boolean(issues.template)}
                  helperText={
                    issues.template ||
                    (!locationId
                      ? messages.hikeWorkflow.chooseLocationFirst
                      : choices.data?.total === 0
                        ? labels.noneAvailable
                        : choices.error || undefined)
                  }
                  onChange={(next) => {
                    request.current = null
                    setTemplate(next)
                    setScope(emptyRouteScope)
                  }}
                />
              </EditorFieldRow>
            )}
            {mode === 'custom' && (
              <FileRow
                source="planning"
                file={files.planning}
                disabled={busy}
                onChange={(file) => {
                  request.current = null
                  setFiles((previous) => ({ ...previous, planning: file }))
                }}
              />
            )}
            {mode !== 'none' && (mode !== 'existing' || templateId) && (
              <RouteScope
                key={templateId || mode}
                value={scope}
                stages={templateStages(route.data)}
                disabled={busy}
                issues={issues}
                onChange={(value) => {
                  request.current = null
                  setScope(value)
                }}
              />
            )}
            {workflow === 'past' &&
              (['recorded', 'mapshare'] as const).map((role) => (
                <FileRow
                  key={role}
                  source={role}
                  file={files[role]}
                  disabled={busy}
                  onChange={(file) => {
                    request.current = null
                    setFiles((previous) => ({ ...previous, [role]: file }))
                  }}
                />
              ))}
            {Object.entries(issues)
              .filter(([field]) => ['recorded', 'planning', 'mapshare'].includes(field))
              .map(([field, issue]) => (
                <Alert key={field} severity="error">
                  {issue}
                </Alert>
              ))}
          </Panel>
        </PanelStack>
      </EditorSection>
      <PersistenceControls
        persisted={false}
        signature={changed ? 'draft' : ''}
        pending={busy}
        action={labels.create}
        showMode={false}
        failure={failure}
        invalid={Object.keys(issues).length > 0}
        operation={labels.applyingSources}
        onSave={create}
      />
    </EditorSections>
  )
}

function HikeDatasets({
  id,
  revision,
  onDirtyChange,
  onWriteChange,
  onSaved,
  onStale,
  disabled,
  ongoing,
  refreshingImport,
}: ImportProps & { id: string }) {
  const [files, setFiles] = useState<Partial<Record<Role, File>>>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [outcome, setOutcome] = useState('')
  const request = useRef<{ key: string; id: string } | null>(null)
  const read = useCallback(
    async (signal: AbortSignal) =>
      record(await api(`hike-imports/${id}/datasets`, 'GET', undefined, signal)),
    [id],
  )
  const { data, refresh } = useEditorRead(read)
  const dirty = Boolean(files.recorded || files.mapshare)
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])

  async function apply(role: 'recorded' | 'mapshare', remove: boolean) {
    const file = remove ? null : files[role]
    if ((!remove && !file) || !revision) {
      return
    }
    const exists = Boolean(data?.[role])
    if (
      (remove || exists) &&
      !(await confirmAdmin(
        'replace',
        labels[remove ? 'removeSource' : 'replaceSource'].replace('{source}', labels[role]),
      ))
    ) {
      return
    }
    setBusy(true)
    onWriteChange?.(true)
    setFailure('')
    setOutcome('')
    const key = role + ':' + (file?.name ?? 'remove')
    if (request.current?.key !== key) {
      request.current = { key, id: crypto.randomUUID() }
    }
    try {
      const applied = record(
        await api(`hike-imports/${id}/datasets/${role}`, 'PUT', {
          request_id: request.current.id,
          expected: revision,
          file: file ? await encodeRouteFile(file) : null,
        }),
      )
      if (remove) {
        setOutcome(labels.datasetRemoved)
      } else if (typeof applied.points === 'number') {
        setOutcome(
          labels.datasetOutcome
            .replace('{applied}', String(applied.points))
            .replace(
              '{duplicates}',
              String(typeof applied.duplicates === 'number' ? applied.duplicates : 0),
            )
            .replace(
              '{excluded}',
              String(typeof applied.excluded === 'number' ? applied.excluded : 0),
            ),
        )
      }
      request.current = null
      setFiles((previous) => ({ ...previous, [role]: undefined }))
      refresh()
      await onSaved(id)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : messages.saveFailed)
      if (error instanceof ApiError && error.status === 412) {
        onStale?.()
      }
    } finally {
      onWriteChange?.(false)
      setBusy(false)
    }
  }

  return (
    <PanelStack>
      {ongoing && <Alert severity="info">{labels.noSourcesOngoing}</Alert>}
      {(['recorded', 'mapshare'] as const).map((role) => {
        const blocked = Boolean(disabled || busy || ongoing || refreshingImport)
        const locked = role === 'mapshare' && data?.mapshare_locked === true
        return (
          <Panel
            key={role}
            title={role === 'recorded' ? labels.actualRoute : messages.garmin.title}
          >
            <FileRow
              source={role}
              file={files[role]}
              disabled={blocked || locked}
              onChange={(file) => {
                request.current = null
                setFiles((previous) => ({ ...previous, [role]: file }))
              }}
            />
            {locked && <Typography variant="body2">{labels.lockedKml}</Typography>}
            <EditorActionRow>
              <Button
                variant="contained"
                disabled={blocked || locked || !files[role] || !revision}
                onClick={() => void apply(role, false)}
              >
                {labels.add}
              </Button>
              {data?.[role] === true && (
                <Button disabled={blocked} onClick={() => void apply(role, true)}>
                  {labels.remove}
                </Button>
              )}
            </EditorActionRow>
          </Panel>
        )
      })}
      {busy && <OperationStatus label={labels.applyingSources} />}
      {refreshingImport && !busy && <OperationStatus label={labels.refreshingPrefilled} />}
      {outcome && (
        <Typography role="status" variant="body2">
          {outcome}
        </Typography>
      )}
      {failure && <Alert severity="error">{failure}</Alert>}
    </PanelStack>
  )
}

export function HikeTemplateUpload({
  id,
  source,
  onSaved,
  onWriteChange,
  onDirtyChange,
  disabled,
}: {
  id: string
  source: Record<string, Json>
  onSaved?: () => void
  onWriteChange: (pending: boolean) => void
  onDirtyChange: (dirty: boolean) => void
  disabled: boolean
}) {
  const [mode, setMode] = useState<'custom' | 'recorded' | ''>('')
  const [file, setFile] = useState<File>()
  const [scope, setScope] = useState(emptyRouteScope)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const operation = useRef<string | null>(null)
  const selectedTemplate = Boolean(source.track_collection_id)
  const locked = selectedTemplate && (source.status === 'ongoing' || source.published === true)
  const finished = source.status === 'completed' || source.status === 'aborted'
  const readDataset = useCallback(
    async (signal: AbortSignal) =>
      record(await api(`hike-imports/${id}/datasets`, 'GET', undefined, signal)),
    [id],
  )
  const datasets = useEditorRead(finished && !locked ? readDataset : undefined)
  const dirty = Boolean(mode)
  useEffect(() => {
    onDirtyChange(dirty)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange])

  async function save() {
    if (!scope.direction || !mode || (mode === 'custom' && !file)) {
      return
    }
    const confirmed =
      selectedTemplate && (await confirmAdmin('changeRouteTemplate', labels.replaceTemplate))
    if (selectedTemplate && !confirmed) {
      return
    }
    setPending(true)
    setFailure('')
    onWriteChange(true)
    try {
      operation.current ??= crypto.randomUUID()
      const planning = file && mode === 'custom' ? await encodeRouteFile(file) : null
      await api(`hike-imports/${id}/template`, 'PUT', {
        request_id: operation.current,
        expected: source.publication_revision ?? null,
        confirmed,
        selection: { mode, direction: scope.direction, planning },
      })
      operation.current = null
      setMode('')
      setFile(undefined)
      setScope(emptyRouteScope)
      onSaved?.()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : messages.saveFailed)
    } finally {
      setPending(false)
      onWriteChange(false)
    }
  }

  return (
    <Panel title={labels.uploadRoute} formWidth="wide" disabled={locked}>
      {locked ? (
        <Typography variant="body2">
          {source.status === 'ongoing'
            ? messages.routeScope.replacementOngoing
            : labels.unpublishToReplace}
        </Typography>
      ) : (
        <>
          <EditorFieldRow>
            <TextField
              select
              label={labels.routeMode}
              value={mode}
              disabled={disabled || pending}
              onChange={(event) => {
                operation.current = null
                setMode(event.target.value as typeof mode)
                setScope(emptyRouteScope)
              }}
            >
              <MenuItem value="">{messages.notSpecified}</MenuItem>
              <MenuItem value="custom">{labels.stageless}</MenuItem>
              {finished && (
                <MenuItem value="recorded" disabled={datasets.data?.recorded !== true}>
                  {labels.derive}
                </MenuItem>
              )}
            </TextField>
          </EditorFieldRow>
          {mode === 'custom' && (
            <FileRow
              source="planning"
              file={file}
              disabled={disabled || pending}
              onChange={(next) => {
                operation.current = null
                setFile(next)
              }}
            />
          )}
          {mode && (
            <>
              <RouteScope
                value={scope}
                disabled={disabled || pending}
                onChange={(value) => {
                  operation.current = null
                  setScope(value)
                }}
              />
              <PersistenceControls
                action={labels.addTemplate}
                showMode={false}
                signature={mode}
                blocked={disabled || !scope.direction || (mode === 'custom' && !file)}
                pending={pending}
                failure={failure}
                onSave={save}
                operation={labels.applyingSources}
              />
            </>
          )}
        </>
      )}
    </Panel>
  )
}
