'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { EditorActionRow, EditorDeleteAction, EntityAction } from './EditorActions'
import { EditorCreation } from './EditorCreation'
import { EditorFieldRow } from './EditorFieldRow'
import { Panel, PanelStack } from './EditorPanels'
import { EditorRecord } from './EditorRecord'
import { EditorWorkspace } from './EditorWorkspace'
import { RouteFileUpload } from './RouteFileUpload'
import { FieldHelp } from './FieldHelp'
import { ShortcutButton } from './ShortcutButton'
import { revealIssues } from './SectionSave'
import { EditorRelationships } from './EditorRelationships'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { EntityHeader } from './EntityHeader'
import { EntityList } from './EntityList/EntityList'
import { OperationStatus, PersistenceControls } from './PersistenceControls'
import { ReferenceField } from './ReferenceField'
import { templateStages } from './RouteScope'
import { UploadGroups } from './UploadButton'
import { StageManagement, type StageWrite } from './StageManagement'
import { useAdminNavigate } from './useAdminNavigate'
import { useEditableRecord } from './useEditableRecord'
import { entityIcons } from '@/admin/entities'
import { encodeRouteFile } from '@/admin/routeUploads'
import { adminHref, type TrackSelection } from '@/admin/routes'
import { record, text, type Json } from '@/admin/resources'
import { changes, fieldChange, withField } from '@/admin/persistence'
import { commandEnterShortcut, commandShiftEnterShortcut, isCommandEnter } from '@/admin/shortcuts'
import { entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'
import { api, ApiError } from '@/admin/client'

const labels = messages.trackCollections
const createTemplate = entityActionLabel('create', labels.entity)
const stageFields = {
  name: labels.stageName,
  stage: labels.stageNumber,
  start: labels.start,
  end: labels.end,
}

function editable(data: Record<string, Json>) {
  return {
    name: data.name ?? '',
    stages: Object.fromEntries(
      templateStages(data).map((stage) => [
        text(stage.id),
        Object.fromEntries(Object.keys(stageFields).map((key) => [key, stage[key] ?? null])),
      ]),
    ),
  }
}

export function TrackCollections({
  selection,
  creating,
  onDirtyChange,
}: {
  selection?: TrackSelection
  creating?: boolean
  onDirtyChange: (dirty: boolean) => void
}) {
  const path = selection ? `track-collections/${selection.id}` : ''
  const read = useCallback(
    async (signal: AbortSignal) => record(await api(path, 'GET', undefined, signal)),
    [path],
  )
  if (path) {
    return (
      <EditorRecord key={path} read={read}>
        {(data) => <TrackEditor path={path} data={data} onDirtyChange={onDirtyChange} />}
      </EditorRecord>
    )
  }
  return creating ? (
    <CreateTemplate onDirtyChange={onDirtyChange} />
  ) : (
    <EntityList resource="track-collections" label={labels.title} />
  )
}

function CreateTemplate({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const navigate = useAdminNavigate()
  const [name, setName] = useState('')
  const [location, setLocation] = useState<Json>(null)
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [invalid, setInvalid] = useState(false)
  const requestId = useRef<string | null>(null)
  const dirty = Boolean(name || file || location)
  useEffect(() => {
    onDirtyChange(dirty || busy)
    return () => {
      onDirtyChange(false)
    }
  }, [busy, dirty, onDirtyChange])

  async function save() {
    setInvalid(!location)
    if (!location) {
      return
    }
    setBusy(true)
    setFailure('')
    requestId.current ??= crypto.randomUUID()
    try {
      const row = record(
        await api('track-collections', 'POST', {
          request_id: requestId.current,
          name,
          location_id: location,
          file: file ? await encodeRouteFile(file) : null,
        }),
      )
      onDirtyChange(false)
      navigate(adminHref('track-collections', text(row.id)), { persisted: true, replace: true })
    } catch (error) {
      setFailure(error instanceof Error ? error.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorCreation entity="trackCollection" title={createTemplate} dirty={dirty}>
      <Panel
        title={labels.metadata}
        icon={entityIcons.trackCollection}
        formWidth="wide"
        dirty={dirty}
      >
        <EditorFieldRow>
          <ReferenceField
            resource="locations"
            label={labels.location}
            required
            value={location}
            disabled={busy}
            onChange={(value) => {
              requestId.current = null
              setLocation(value)
              setInvalid(false)
            }}
            error={invalid}
            helperText={invalid ? messages.persistence.required : undefined}
          />
        </EditorFieldRow>
        <EditorFieldRow>
          <TextField
            label={labels.templateName}
            {...fieldChange(name, '')}
            value={name}
            onChange={(event) => {
              requestId.current = null
              setName(event.target.value)
            }}
            disabled={busy}
            slotProps={{ htmlInput: { 'aria-label': labels.templateName } }}
          />
        </EditorFieldRow>
        <UploadGroups afterFields>
          <RouteFileUpload
            source="planning"
            label={labels.upload}
            file={file}
            disabled={busy}
            onChange={(next) => {
              requestId.current = null
              setFile(next)
            }}
          />
        </UploadGroups>
        <PersistenceControls
          persisted={false}
          showMode={false}
          signature={dirty ? 'draft' : ''}
          action={createTemplate}
          mobileAction={createTemplate}
          failure={failure}
          pending={busy}
          invalid={invalid}
          onSave={save}
        />
      </Panel>
    </EditorCreation>
  )
}

function TrackEditor({
  path,
  data: initial,
  onDirtyChange,
}: {
  path: string
  data: Record<string, Json>
  onDirtyChange: (dirty: boolean) => void
}) {
  const navigate = useAdminNavigate()
  const [source, setSource] = useState(initial)
  const edits = useEditableRecord(() => editable(source))
  const { value, baseline: savedValue } = edits
  const working = record(value)
  const dirty = changes(savedValue, value).length > 0
  const [selected, setSelected] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const reviewTrigger = useRef<HTMLButtonElement>(null)
  const stageNameInput = useRef<HTMLInputElement>(null)
  const reviewingBefore = useRef(false)
  const [operation, setOperation] = useState<
    'save' | 'publish' | 'unpublish' | 'delete' | 'update'
  >()
  const busy = Boolean(operation)
  const [failure, setFailure] = useState('')
  const [failedSave, setFailedSave] = useState(false)
  const [issues, setIssues] = useState<Record<string, string>>({})
  const savedFields = record(savedValue)
  const metadataComplete =
    text(working.name).trim() &&
    Object.values(record(working.stages)).every((stage) => {
      const row = record(stage)
      return text(row.start).trim() && text(row.end).trim()
    })
  const [owner, setOwner] = useState<Json>(null)
  const [duplicating, setDuplicating] = useState(false)
  const duplicateRequest = useRef<string | null>(null)
  const stages = templateStages(source)
  const active = stages.find((stage) => stage.id === selected) ?? stages.at(0)
  const activeId = text(active?.id)
  const activePosition = stages.indexOf(active ?? {})
  const firstStage = activePosition === 0
  const lastStage = activePosition === stages.length - 1
  const stageValues = record(record(working.stages)[activeId])
  const structural = source.can_edit_structure === true
  const restrictions = [
    source.published === true && labels.structureRestrictions.published,
    source.can_delete === false && labels.structureRestrictions.used,
    Boolean(source.hike_id) && labels.structureRestrictions.hikeOwned,
    !source.location_id && !source.hike_id && labels.management.missingOwner,
  ].filter((reason): reason is string => typeof reason === 'string')

  useEffect(() => {
    onDirtyChange(dirty || busy)
    return () => {
      onDirtyChange(false)
    }
  }, [busy, dirty, onDirtyChange])

  useEffect(() => {
    if (reviewing) {
      stageNameInput.current?.focus()
    } else if (reviewingBefore.current) {
      reviewTrigger.current?.focus()
    }
    reviewingBefore.current = reviewing
  }, [activeId, reviewing])

  async function write(
    suffix: string,
    method: 'PUT' | 'PATCH' | 'POST' | 'DELETE',
    body?: Json | (() => Promise<Json>),
    feedback: 'editor' | 'stage' = 'editor',
  ) {
    const saving = method === 'PATCH'
    const submission = edits.begin(saving ? changes(savedValue, value) : [])
    if (!submission) {
      return false
    }
    setOperation(
      saving
        ? 'save'
        : suffix === '/publication'
          ? source.published
            ? 'unpublish'
            : 'publish'
          : method === 'DELETE' && !suffix
            ? 'delete'
            : 'update',
    )
    setFailure('')
    if (saving) {
      setFailedSave(false)
    }
    try {
      const updated = record(
        await api(path + suffix, method, typeof body === 'function' ? await body() : body),
      )
      if (suffix === '/duplicate') {
        navigate(adminHref('track-collections', text(updated.id)), { persisted: true })
      } else if (method === 'DELETE' && suffix === '') {
        navigate(adminHref('track-collections'), { persisted: true })
      } else {
        setSource(updated)
        submission.acknowledge(editable(updated))
        setIssues({})
      }
      return updated
    } catch (error) {
      if (feedback === 'stage') {
        throw error instanceof Error ? error : new Error(messages.saveFailed)
      }
      const contextual = error instanceof ApiError ? error.issues : []
      if (contextual.length > 0) {
        setIssues(
          Object.fromEntries(contextual.map((issue) => [issue.path.join('.'), issue.message])),
        )
        const stage = contextual.find(({ path }) => path[0] === 'stages' && path.length > 2)
        if (stage && !reviewing) {
          setSelected(stage.path[1])
        }
        requestAnimationFrame(() => {
          revealIssues(contextual, 'metadata')
        })
      } else {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
      if (saving) {
        setFailedSave(true)
      }
      return false
    } finally {
      submission.finish()
      setOperation(undefined)
    }
  }

  async function saveMetadata() {
    return !dirty || (await write('', 'PATCH', { changes: changes(savedValue, value) }))
  }

  async function reviewMove(delta: -1 | 1) {
    if (busy || (delta < 0 && firstStage) || !(await saveMetadata())) {
      return
    }
    if (delta > 0 && lastStage) {
      setReviewing(false)
    } else {
      setSelected(text(stages[activePosition + delta]?.id))
    }
  }

  function changeField(path: string[], next: Json) {
    const key = path.join('.')
    setIssues((current) =>
      Object.fromEntries(Object.entries(current).filter(([field]) => field !== key)),
    )
    edits.edit(withField(value, path, next))
  }

  async function changePublication() {
    const published = source.published === true
    if (
      await confirmAdmin(
        published ? 'unpublish' : 'publish',
        published ? labels.unpublish : labels.publish,
      )
    ) {
      await write('/publication', 'PUT', { published: !published })
    }
  }

  async function remove(suffix: string, subject: string, description: string) {
    if (await confirmAdmin('delete', description, subject)) {
      await write(suffix, 'DELETE')
    }
  }

  const writeStage: StageWrite = async (suffix, method, body) =>
    (await write(suffix, method, body, 'stage')) || undefined

  return (
    <EditorWorkspace entity="trackCollection">
      <EditorSections
        header={
          <Stack gap={1.5}>
            {operation && operation !== 'save' && (
              <OperationStatus
                label={
                  {
                    publish: messages.persistence.publishing,
                    unpublish: messages.persistence.unpublishing,
                    delete: messages.persistence.deleting,
                    update: messages.persistence.processing,
                  }[operation]
                }
              />
            )}
            <EntityHeader
              entity="trackCollection"
              name={text(source.name) || messages.entityList.untitled}
              breadcrumbName={text(source.name)}
              dirty={dirty}
              publication={{ published: source.published === true }}
              relationships={<EditorRelationships resource="track-collections" saved={source} />}
              actions={
                <>
                  <EntityAction disabled={busy || dirty} onClick={() => void changePublication()}>
                    {source.published ? labels.unpublish : labels.publish}
                  </EntityAction>
                  <Button
                    disabled={busy || dirty}
                    onClick={() => {
                      setDuplicating(!duplicating)
                    }}
                  >
                    {labels.duplicate}
                  </Button>
                  {source.can_promote === true && (
                    <Button disabled={busy || dirty} onClick={() => void write('/promote', 'POST')}>
                      {labels.promote}
                    </Button>
                  )}
                  <EditorDeleteAction
                    label={labels.deleteCollection}
                    disabled={busy || dirty || source.can_delete !== true}
                    onDelete={() => {
                      void remove(
                        '',
                        labels.templateName,
                        labels.confirmDelete.replace('{name}', text(source.name)),
                      )
                    }}
                    explanation={source.can_delete === true ? undefined : labels.deleteDependencies}
                  />
                </>
              }
            />
          </Stack>
        }
        linked
        sequentialNavigation
        indicateDirty
        initialSection="metadata"
        structure={[
          {
            id: 'metadata',
            title: labels.metadata,
            progress: metadataComplete ? 'ready' : 'missing',
          },
          {
            id: 'itinerary',
            title: labels.management.title,
            progress: stages.length > 0 ? 'ready' : 'missing',
          },
        ]}
      >
        <PanelStack>
          {duplicating && (
            <Panel title={labels.duplicate} icon={entityIcons.trackCollection} formWidth="wide">
              <EditorFieldRow>
                <ReferenceField
                  resource="locations"
                  value={owner}
                  label={labels.location}
                  required
                  disabled={busy}
                  onChange={(value) => {
                    duplicateRequest.current = null
                    setOwner(value)
                  }}
                />
              </EditorFieldRow>
              <EditorActionRow>
                <Button
                  variant="contained"
                  disabled={!owner || busy}
                  onClick={() => {
                    duplicateRequest.current ??= crypto.randomUUID()
                    void write('/duplicate', 'POST', {
                      location_id: owner,
                      request_id: duplicateRequest.current,
                    })
                  }}
                >
                  {labels.duplicate}
                </Button>
              </EditorActionRow>
            </Panel>
          )}
          <EditorSection sectionId="metadata" title={labels.metadata} dirty={dirty}>
            <Panel formWidth="wide">
              <Stack
                gap={1}
                data-admin-save-pending={operation === 'save' || undefined}
                onKeyDown={(event) => {
                  if (reviewing && isCommandEnter(event, event.shiftKey)) {
                    event.preventDefault()
                    event.stopPropagation()
                    void reviewMove(event.shiftKey ? -1 : 1)
                  }
                }}
              >
                {activeId && (
                  <EditorActionRow inline>
                    {reviewing ? (
                      <>
                        <Typography variant="subtitle1" sx={{ mr: 'auto' }}>
                          {labels.review.title}
                        </Typography>
                        <Button
                          disabled={busy}
                          onClick={() => {
                            setReviewing(false)
                          }}
                        >
                          {labels.review.exit}
                        </Button>
                      </>
                    ) : (
                      <Button
                        ref={reviewTrigger}
                        disabled={busy}
                        onClick={() => {
                          setReviewing(true)
                        }}
                      >
                        {labels.review.start}
                      </Button>
                    )}
                  </EditorActionRow>
                )}
                <EditorFieldRow>
                  <TextField
                    data-field="name"
                    {...fieldChange(working.name, savedFields.name)}
                    label={labels.templateName}
                    required
                    value={text(working.name)}
                    disabled={busy}
                    error={Boolean(issues.name)}
                    helperText={issues.name}
                    onChange={(event) => {
                      changeField(['name'], event.target.value)
                    }}
                    slotProps={{ htmlInput: { 'aria-label': labels.templateName } }}
                  />
                </EditorFieldRow>
                {stages.length > 0 && (
                  <EditorFieldRow>
                    <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
                      <TextField
                        select
                        label={labels.routeStage}
                        value={activeId}
                        disabled={busy || reviewing}
                        sx={reviewing ? { flex: '1 1 11rem', minWidth: 0 } : undefined}
                        onChange={(event) => {
                          setSelected(event.target.value)
                        }}
                      >
                        {stages.map((stage) => (
                          <MenuItem key={text(stage.id)} value={text(stage.id)}>
                            {String(Number(stage.position) + 1)} ·{' '}
                            {text(stage.name) || labels.stageName}
                          </MenuItem>
                        ))}
                      </TextField>
                      {reviewing && (
                        <FieldHelp role="status">
                          {labels.review.position
                            .replace('{position}', String(activePosition + 1))
                            .replace('{total}', String(stages.length))}
                        </FieldHelp>
                      )}
                    </Stack>
                  </EditorFieldRow>
                )}
                {activeId &&
                  Object.entries(stageFields).map(([field, label]) => {
                    const issue = issues[`stages.${activeId}.${field}`]
                    return (
                      <EditorFieldRow key={field}>
                        <TextField
                          data-field={`stages.${activeId}.${field}`}
                          {...fieldChange(
                            stageValues[field],
                            record(record(savedFields.stages)[activeId])[field],
                          )}
                          label={label}
                          inputRef={field === 'name' ? stageNameInput : undefined}
                          value={text(stageValues[field])}
                          disabled={busy}
                          error={Boolean(issue)}
                          required={field === 'start' || field === 'end'}
                          helperText={issue}
                          onChange={(event) => {
                            changeField(['stages', activeId, field], event.target.value || null)
                          }}
                          slotProps={{ htmlInput: { 'aria-label': label } }}
                        />
                      </EditorFieldRow>
                    )
                  })}
                <PersistenceControls
                  signature={dirty ? JSON.stringify(value) : ''}
                  pending={operation === 'save'}
                  blocked={busy && operation !== 'save'}
                  failed={failedSave && Object.keys(issues).length === 0}
                  action={labels.saveTemplate}
                  invalid={Object.keys(issues).length > 0}
                  saveActions={
                    reviewing ? (
                      <>
                        <ShortcutButton
                          shortcut={commandShiftEnterShortcut}
                          disabled={busy || firstStage}
                          onClick={() => {
                            void reviewMove(-1)
                          }}
                        >
                          {labels.review.previous}
                        </ShortcutButton>
                        <ShortcutButton
                          variant="contained"
                          shortcut={commandEnterShortcut}
                          disabled={busy}
                          onClick={() => {
                            void reviewMove(1)
                          }}
                        >
                          {lastStage ? labels.review.finish : labels.review.next}
                        </ShortcutButton>
                      </>
                    ) : undefined
                  }
                  onSave={async () => {
                    await saveMetadata()
                  }}
                />
                {reviewing && (firstStage || lastStage) && (
                  <FieldHelp>{firstStage ? labels.review.first : labels.review.last}</FieldHelp>
                )}
              </Stack>
            </Panel>
          </EditorSection>
          <EditorSection sectionId="itinerary" title={labels.management.title}>
            <StageManagement
              stages={stages}
              version={text(source.itinerary_version)}
              editable={structural}
              restrictions={restrictions}
              busy={busy}
              dirty={dirty}
              issues={issues}
              write={writeStage}
            />
          </EditorSection>
        </PanelStack>
      </EditorSections>
      {failure && <Alert severity="error">{failure}</Alert>}
    </EditorWorkspace>
  )
}
