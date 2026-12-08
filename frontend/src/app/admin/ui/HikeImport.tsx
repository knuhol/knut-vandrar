'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, TextField, Typography } from '@mui/material'

import { EditorActionRow } from './EditorActions'
import { EditorFieldRow } from './EditorFieldRow'
import { Panel, PanelStack } from './EditorPanels'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { OperationStatus, PersistenceControls } from './PersistenceControls'
import { ReferenceField } from './ReferenceField'
import { emptyRouteScope, RouteScope, templateStages } from './RouteScope'
import { TemplatePreparation, endpointNames, useTemplatePreparation } from './TemplatePreparation'
import { RouteFileUpload, type RouteUploadRole } from './RouteFileUpload'
import { FieldHelp } from './FieldHelp'
import { UploadGroups } from './UploadButton'
import { revealIssues } from './SectionSave'
import { useEditorRead } from './useEditorRead'
import { encodeRouteFile } from '@/admin/routeUploads'
import { entityIcons } from '@/admin/entities'
import { record, text, type Json } from '@/admin/resources'
import { entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'
import { api, ApiError } from '@/admin/client'

const labels = messages.hikeImport
const createHike = entityActionLabel('create', 'hike')
type Role = RouteUploadRole
type TemplateMode = 'none' | 'existing' | 'custom' | 'recorded'

function displayChoice(item: Json) {
  const row = record(item)
  return row.published === false
    ? labels.draftLabel.replace('{name}', text(row.name))
    : text(row.name)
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

function uploadScopeSelection(scope: typeof emptyRouteScope) {
  return {
    direction: scope.direction,
    start_position: scope.start_stage === null ? null : Number(scope.start_stage),
    end_position: scope.end_stage === null ? null : Number(scope.end_stage),
  }
}

function CreateHike({ onSaved, onDirtyChange }: ImportProps) {
  const [workflow, setWorkflow] = useState<'plan' | 'past'>('plan')
  const [location, setLocation] = useState<Json>(null)
  const [terminal, setTerminal] = useState('completed')
  const [mode, setMode] = useState<TemplateMode>('none')
  const [template, setTemplate] = useState<Json>(null)
  const [files, setFiles] = useState<Partial<Record<Role, File>>>({})
  const preparation = useTemplatePreparation(
    mode === 'custom' ? 'upload' : mode === 'recorded' ? 'uploadedRecording' : 'inactive',
    files.recorded,
  )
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
    const newTemplate = mode === 'custom' || mode === 'recorded'
    const problem: Record<string, string> = !location
      ? { location_id: messages.persistence.required }
      : mode === 'existing' && !templateId
        ? { template: messages.persistence.required }
        : newTemplate && Object.keys(preparation.validate()).length > 0
          ? preparation.validate()
          : (mode === 'existing' || mode === 'custom') && !scope.direction
            ? { route_direction: messages.routeScope.required }
            : {}
    setIssues(problem)
    if (Object.keys(problem).length > 0) {
      const fieldIssues = Object.entries(problem).flatMap(([field, message]) =>
        message ? [{ path: [field], message }] : [],
      )
      requestAnimationFrame(() => {
        revealIssues(fieldIssues)
      })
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
              ...(mode === 'existing'
                ? scope
                : mode === 'custom'
                  ? uploadScopeSelection(scope)
                  : {}),
              template_id: mode === 'existing' ? templateId : null,
              ...(newTemplate && {
                orientation: preparation.orientation,
                template_name: preparation.name,
                planning: mode === 'custom' ? await preparation.encode() : null,
              }),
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
      if (error instanceof ApiError && error.issues.length > 0) {
        const contextual = error.issues.map((issue) => ({
          ...issue,
          path: ['planning', 'recorded', 'mapshare'].includes(issue.path.at(-1) ?? '')
            ? issue.path.slice(-1)
            : issue.path,
        }))
        setIssues(
          Object.fromEntries(contextual.map((issue) => [issue.path.join('.'), issue.message])),
        )
        requestAnimationFrame(() => {
          revealIssues(contextual)
        })
      } else {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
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
                preparation.reset()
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
                  preparation.reset()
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
          </Panel>
          {mode === 'recorded' && (
            <Panel formWidth="wide">
              <RouteFileUpload
                source="recorded"
                file={files.recorded}
                showPreview={false}
                error={issues.recorded}
                disabled={busy}
                onChange={(file) => {
                  request.current = null
                  preparation.reset()
                  setFiles((previous) => ({ ...previous, recorded: file }))
                  setIssues({})
                }}
              />
            </Panel>
          )}
          {(mode === 'custom' || (mode === 'recorded' && files.recorded)) && (
            <TemplatePreparation
              preparation={preparation}
              disabled={busy}
              issues={issues}
              onChange={(scopeChanged) => {
                request.current = null
                setIssues({})
                if (scopeChanged) {
                  setScope(emptyRouteScope)
                }
              }}
            />
          )}
          <PreparedTraversal
            mode={mode}
            preparation={preparation}
            templateId={templateId}
            existingStages={templateStages(route.data)}
            scope={scope}
            disabled={busy}
            issues={issues}
            onChange={(value) => {
              request.current = null
              setScope(value)
            }}
          />
          {workflow === 'past' && (
            <Panel formWidth="wide">
              <UploadGroups>
                {(mode === 'recorded'
                  ? (['mapshare'] as const)
                  : (['recorded', 'mapshare'] as const)
                ).map((role) => (
                  <RouteFileUpload
                    key={role}
                    source={role}
                    file={files[role]}
                    error={issues[role]}
                    disabled={busy}
                    onChange={(file) => {
                      request.current = null
                      setFiles((previous) => ({ ...previous, [role]: file }))
                      setIssues((previous) => ({ ...previous, [role]: '' }))
                    }}
                  />
                ))}
              </UploadGroups>
            </Panel>
          )}
        </PanelStack>
      </EditorSection>
      <PersistenceControls
        persisted={false}
        signature={changed ? 'draft' : ''}
        pending={busy}
        action={createHike}
        mobileAction={createHike}
        showMode={false}
        failure={failure}
        invalid={Object.keys(issues).length > 0}
        operation={labels.applyingSources}
        onSave={create}
      />
    </EditorSections>
  )
}

function PreparedTraversal({
  mode,
  preparation,
  templateId,
  existingStages,
  scope,
  disabled,
  issues,
  onChange,
}: {
  mode: TemplateMode
  preparation: ReturnType<typeof useTemplatePreparation>
  templateId?: string
  existingStages?: ReturnType<typeof templateStages>
  scope: typeof emptyRouteScope
  disabled: boolean
  issues: Record<string, string>
  onChange: (scope: typeof emptyRouteScope) => void
}) {
  const copy = messages.templatePreparation
  if (
    mode === 'none' ||
    (mode === 'existing' ? !templateId : !preparation.orientation || !preparation.preview)
  ) {
    return null
  }
  const preparedStages = preparation.stages?.map((stage) => ({
    ...stage,
    id: String(stage.position),
    position: stage.position - 1,
  }))
  const recorded = preparation.preview?.preserve
  return (
    <Panel title={copy.traversal} entity="hike" formWidth="wide">
      {mode === 'recorded' ? (
        <>
          <Typography>
            {messages.routeScope.direction} ·{' '}
            {preparation.orientation === 'reverse'
              ? messages.routeScope.backward
              : messages.routeScope.forward}
          </Typography>
          {recorded && endpointNames(recorded[0]?.start, recorded.at(-1)?.end) && (
            <FieldHelp>
              {copy.recorded} · {endpointNames(recorded[0]?.start, recorded.at(-1)?.end)}
            </FieldHelp>
          )}
        </>
      ) : (
        <RouteScope
          key={mode === 'existing' ? templateId : preparation.orientation}
          value={scope}
          stages={mode === 'existing' ? existingStages : preparedStages}
          disabled={disabled}
          issues={issues}
          onChange={onChange}
        />
      )}
    </Panel>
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
  const [fileIssues, setFileIssues] = useState<Partial<Record<'recorded' | 'mapshare', string>>>({})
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
      if (error instanceof ApiError && error.issues.length > 0) {
        setFileIssues((previous) => ({ ...previous, [role]: error.issues[0].message }))
      } else {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
      if (error instanceof ApiError && error.status === 412) {
        onStale?.()
      }
    } finally {
      onWriteChange?.(false)
      setBusy(false)
    }
  }

  return (
    <UploadGroups>
      {ongoing && <Alert severity="info">{labels.noSourcesOngoing}</Alert>}
      {(['recorded', 'mapshare'] as const).map((role) => {
        const blocked = Boolean(disabled || busy || ongoing || refreshingImport)
        const locked = role === 'mapshare' && data?.mapshare_locked === true
        return (
          <Panel
            key={role}
            title={role === 'recorded' ? labels.actualRoute : messages.garmin.title}
            entity={role === 'recorded' ? 'hike' : 'garmin'}
          >
            <RouteFileUpload
              source={role}
              file={files[role]}
              error={fileIssues[role]}
              disabled={blocked || locked}
              onChange={(file) => {
                request.current = null
                setFileIssues((previous) => ({ ...previous, [role]: undefined }))
                setFiles((previous) => ({ ...previous, [role]: file }))
              }}
            />
            {locked && <FieldHelp>{labels.lockedKml}</FieldHelp>}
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
    </UploadGroups>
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
  const preparation = useTemplatePreparation(
    mode === 'custom' ? 'upload' : mode === 'recorded' ? 'savedRecording' : 'inactive',
    undefined,
    id,
  )
  const [scope, setScope] = useState(emptyRouteScope)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const [issues, setIssues] = useState<Record<string, string>>({})
  const operation = useRef<string | null>(null)
  const uploadScope = useRef<HTMLDivElement>(null)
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
    if (!mode) {
      return
    }
    const issues = preparation.validate()
    if (mode === 'custom' && !scope.direction && Object.keys(issues).length === 0) {
      issues.route_direction = messages.routeScope.required
    }
    if (Object.keys(issues).length > 0) {
      setIssues(issues)
      requestAnimationFrame(() => {
        if (uploadScope.current) {
          revealIssues(
            Object.entries(issues).map(([field, message]) => ({ path: [field], message })),
            uploadScope.current,
          )
        }
      })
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
      const planning = mode === 'custom' ? await preparation.encode() : null
      await api(`hike-imports/${id}/template`, 'PUT', {
        request_id: operation.current,
        expected: source.publication_revision ?? null,
        confirmed,
        selection: {
          mode,
          ...(mode === 'custom' && uploadScopeSelection(scope)),
          planning,
          orientation: preparation.orientation,
          template_name: preparation.name,
        },
      })
      operation.current = null
      setMode('')
      preparation.reset()
      setScope(emptyRouteScope)
      setIssues({})
      onSaved?.()
    } catch (error) {
      if (error instanceof ApiError && error.issues.length > 0) {
        setIssues(
          Object.fromEntries<string>(
            error.issues.flatMap((item) => {
              const field = item.path.at(-1)
              return field ? [[field, item.message] as const] : []
            }),
          ),
        )
      } else {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
    } finally {
      setPending(false)
      onWriteChange(false)
    }
  }

  return (
    <div ref={uploadScope}>
      <PanelStack>
        <Panel
          title={labels.uploadRoute}
          entity="trackCollection"
          icon={entityIcons.trackCollection}
          formWidth="wide"
          disabled={locked}
          unavailableReason={
            source.status === 'ongoing'
              ? messages.routeScope.replacementOngoing
              : labels.unpublishToReplace
          }
        >
          <EditorFieldRow>
            <TextField
              select
              label={labels.routeMode}
              value={mode}
              disabled={locked || disabled || pending}
              onChange={(event) => {
                operation.current = null
                setMode(event.target.value as typeof mode)
                preparation.reset()
                setIssues({})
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
        </Panel>
        {!locked && mode && (
          <>
            <TemplatePreparation
              preparation={preparation}
              disabled={disabled || pending}
              issues={issues}
              onChange={(scopeChanged) => {
                operation.current = null
                if (scopeChanged) {
                  setScope(emptyRouteScope)
                }
                setIssues({})
              }}
            />
            <PreparedTraversal
              mode={mode}
              preparation={preparation}
              scope={scope}
              disabled={disabled || pending}
              issues={issues}
              onChange={(value) => {
                operation.current = null
                setScope(value)
                setIssues({})
              }}
            />
            <PersistenceControls
              action={labels.addTemplate}
              mobileAction={labels.addTemplate}
              automatic={false}
              showMode={false}
              signature={mode}
              blocked={disabled}
              invalid={Object.keys(issues).length > 0}
              pending={pending}
              failure={failure}
              onSave={save}
              operation={labels.applyingSources}
            />
          </>
        )}
      </PanelStack>
    </div>
  )
}
