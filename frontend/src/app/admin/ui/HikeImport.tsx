'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, MenuItem, TextField, Typography } from '@mui/material'

import { EditorActionRow } from './EditorActions/EditorActions'
import { EditorFieldRow } from './EditorFieldRow/EditorFieldRow'
import { Panel, PanelStack } from './EditorPanels/EditorPanels'
import { EditorSection } from './EditorSection/EditorSection'
import { EditorSections } from './EditorSections/EditorSections'
import { PersistenceControls } from './PersistenceControls/PersistenceControls'
import { ReferenceField } from './ReferenceField/ReferenceField'
import { emptyRouteScope, RouteScope, templateStages } from './RouteScope/RouteScope'
import {
  TemplatePreparation,
  endpointNames,
  useTemplatePreparation,
} from './TemplatePreparation/TemplatePreparation'
import {
  ActualRoutePanels,
  RouteFileUpload,
  type RouteUploadRole,
} from './RouteFileUpload/RouteFileUpload'
import { FieldHelp } from './FieldHelp/FieldHelp'
import { revealIssues, useExplicitFieldErrors } from './SectionSave'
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

type ImportProps = {
  onDirtyChange?: (dirty: boolean) => void
  onSaved: (id: string) => void | Promise<void>
}

function uploadScopeSelection(scope: typeof emptyRouteScope) {
  return {
    direction: scope.direction,
    start_position: scope.start_stage === null ? null : Number(scope.start_stage),
    end_position: scope.end_stage === null ? null : Number(scope.end_stage),
  }
}

export function HikeImport({ onSaved, onDirtyChange }: ImportProps) {
  const [workflow, setWorkflow] = useState<'plan' | 'past'>('plan')
  const [location, setLocation] = useState<Json>(null)
  const [terminal, setTerminal] = useState('completed')
  const [mode, setMode] = useState<TemplateMode>('none')
  const [template, setTemplate] = useState<Json>(null)
  const [files, setFiles] = useState<Partial<Record<Role, File>>>({})

  let preparationMode: 'upload' | 'uploadedRecording' | 'inactive'
  if (mode === 'custom') {
    preparationMode = 'upload'
  } else if (mode === 'recorded') {
    preparationMode = 'uploadedRecording'
  } else {
    preparationMode = 'inactive'
  }

  const preparation = useTemplatePreparation(preparationMode, files.recorded)
  const [scope, setScope] = useState(emptyRouteScope)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const validation = useExplicitFieldErrors()
  const { issues } = validation
  const request = useRef<string | null>(null)
  const changed = Boolean(location || mode !== 'none' || Object.values(files).some(Boolean))
  const locationId = text(location)
  const recordingRequired = workflow === 'past' && mode === 'recorded'
  const newTemplate = mode === 'custom' || mode === 'recorded'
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
  const sourceSelected = mode === 'recorded' ? files.recorded : preparation.file
  const preparationIssues = newTemplate ? preparation.validate() : {}
  const previewPending = Boolean(newTemplate && sourceSelected && !preparation.preview)
  const directionRequired =
    (mode === 'existing' && Boolean(templateId)) ||
    (mode === 'custom' && Boolean(preparation.orientation))
  const preparationMissing =
    (mode === 'existing' && !templateId && (!locationId || Boolean(choices.data))) ||
    (!previewPending && Object.keys(preparationIssues).length > 0) ||
    (directionRequired && !scope.direction)
  const preparationUnassessed =
    (mode === 'existing' && !templateId && !choices.data) || previewPending

  let preparationProgress
  if (preparationMissing) {
    preparationProgress = 'missing' as const
  } else if (preparationUnassessed) {
    preparationProgress = 'unknown' as const
  } else if (mode !== 'none' || Object.values(files).some(Boolean)) {
    preparationProgress = 'ready' as const
  } else {
    preparationProgress = 'optional' as const
  }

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
    const problem = { ...preparationIssues }
    if (!locationId) {
      problem.location_id = messages.persistence.required
    }
    if (mode === 'existing' && !templateId) {
      problem.template = messages.persistence.required
    }
    if (recordingRequired && problem.file) {
      problem.recorded = files.recorded ? problem.file : labels.recordedRequired
      delete problem.file
    }
    if (directionRequired && !scope.direction) {
      problem.route_direction = messages.routeScope.required
    }
    setFailure('')
    const fieldIssues = Object.entries(problem).map(([field, message]) => ({
      path: [field],
      message,
    }))
    validation.assign(fieldIssues, true)
    if (fieldIssues.length > 0) {
      return
    }
    setBusy(true)
    try {
      request.current ??= crypto.randomUUID()
      const recorded =
        workflow === 'past' && files.recorded ? await encodeRouteFile(files.recorded) : null
      const mapshare =
        workflow === 'past' && files.mapshare ? await encodeRouteFile(files.mapshare) : null

      let routeScope
      if (mode === 'existing') {
        routeScope = scope
      } else if (mode === 'custom') {
        routeScope = uploadScopeSelection(scope)
      } else {
        routeScope = {}
      }

      const selection =
        mode === 'none'
          ? null
          : {
              mode,
              ...routeScope,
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
        validation.assign(contextual, true)
      } else {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
    } finally {
      setBusy(false)
    }
  }

  let templateHint
  if (!locationId) {
    templateHint = messages.hikeWorkflow.chooseLocationFirst
  } else if (choices.data?.total === 0) {
    templateHint = labels.noneAvailable
  } else {
    templateHint = choices.error || undefined
  }

  return (
    <EditorSections
      numbered
      initialSection="required"
      structure={[
        { id: 'required', title: labels.required, progress: locationId ? 'ready' : 'missing' },
        { id: 'preparation', title: labels.optional, progress: preparationProgress },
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
              validation.clear()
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
          <EditorFieldRow field="location_id">
            <ReferenceField
              resource="locations"
              label={labels.locationMode}
              value={location}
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
                validation.clear('location_id')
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
      <EditorSection sectionId="preparation" title={labels.optional} progress={preparationProgress}>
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
                  validation.clear()
                }}
              >
                <MenuItem value="none">{labels.noTemplate}</MenuItem>
                <MenuItem value="existing">{labels.existingCollection}</MenuItem>
                <MenuItem value="custom">{labels.stageless}</MenuItem>
                {workflow === 'past' && <MenuItem value="recorded">{labels.derive}</MenuItem>}
              </TextField>
            </EditorFieldRow>
            {mode === 'existing' && (
              <EditorFieldRow field="template">
                <ReferenceField
                  key={locationId}
                  resource="track-collections"
                  filters={{ location_id: locationId }}
                  value={templateId || null}
                  selectedName={items.length === 1 ? text(record(items[0]).name) : undefined}
                  required
                  label={labels.collection}
                  resolveSelected
                  disabled={!locationId || busy}
                  error={Boolean(issues.template)}
                  helperText={issues.template || templateHint}
                  onChange={(next) => {
                    request.current = null
                    setTemplate(next)
                    setScope(emptyRouteScope)
                    validation.clear('template')
                  }}
                />
              </EditorFieldRow>
            )}
          </Panel>
          {workflow === 'past' && (
            <ActualRoutePanels
              renderSource={(role) => (
                <RouteFileUpload
                  source={role}
                  file={files[role]}
                  showPreview={role !== 'recorded' || mode !== 'recorded'}
                  required={role === 'recorded' && recordingRequired}
                  help={
                    role === 'recorded' && recordingRequired && !files.recorded
                      ? labels.recordedRequired
                      : undefined
                  }
                  error={
                    issues[role] ||
                    (role === 'recorded' && recordingRequired ? preparation.error : undefined)
                  }
                  disabled={busy}
                  onChange={(file) => {
                    request.current = null
                    setFiles((previous) => ({ ...previous, [role]: file }))
                    if (mode === 'recorded' && role === 'recorded') {
                      preparation.reset()
                      validation.clear()
                    } else {
                      validation.clear(role)
                    }
                  }}
                />
              )}
            />
          )}
          {(mode === 'custom' || (mode === 'recorded' && files.recorded)) && (
            <TemplatePreparation
              preparation={preparation}
              disabled={busy}
              issues={issues}
              onChange={(scopeChanged) => {
                request.current = null
                validation.clear()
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
              validation.clear('route_direction')
            }}
          />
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

  let preparationMode: 'upload' | 'savedRecording' | 'inactive'
  if (mode === 'custom') {
    preparationMode = 'upload'
  } else if (mode === 'recorded') {
    preparationMode = 'savedRecording'
  } else {
    preparationMode = 'inactive'
  }

  const preparation = useTemplatePreparation(preparationMode, undefined, id)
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
