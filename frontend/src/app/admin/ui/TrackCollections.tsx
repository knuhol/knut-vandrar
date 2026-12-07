'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { EditorActionRow, EditorDeleteAction } from './EditorActions'
import { EditorCreation } from './EditorCreation'
import { EditorFieldRow } from './EditorFieldRow'
import { Panel, PanelStack } from './EditorPanels'
import { EditorRecord } from './EditorRecord'
import { EditorRelationships } from './EditorRelationships'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { EntityHeader } from './EntityHeader'
import { EntityList } from './EntityList/EntityList'
import { OperationStatus, PersistenceControls } from './PersistenceControls'
import { ReferenceField } from './ReferenceField'
import { templateStages } from './RouteScope'
import { UploadButton } from './UploadButton'
import { useAdminNavigate } from './useAdminNavigate'
import { useEditableRecord } from './useEditableRecord'
import { encodeRouteFile } from '@/admin/routeUploads'
import { adminHref, type TrackSelection } from '@/admin/routes'
import { record, text, type Json } from '@/admin/resources'
import { changes, withField } from '@/admin/persistence'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'
import { api, ApiError } from '@/admin/client'

const labels = messages.trackCollections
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
    <EditorCreation entity="trackCollection" title={labels.create} dirty={dirty}>
      <Panel title={labels.metadata} formWidth="wide" dirty={dirty}>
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
            value={name}
            onChange={(event) => {
              requestId.current = null
              setName(event.target.value)
            }}
            disabled={busy}
            slotProps={{ htmlInput: { 'aria-label': labels.templateName } }}
          />
        </EditorFieldRow>
        <UploadButton
          label={labels.upload}
          accept=".gpx,.zip"
          disabled={busy}
          onFiles={([next]) => {
            requestId.current = null
            setFile(next)
          }}
        />
        {file && <Typography variant="body2">{file.name}</Typography>}
        <PersistenceControls
          persisted={false}
          showMode={false}
          signature={dirty ? 'draft' : ''}
          action={labels.create}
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
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [issues, setIssues] = useState<Record<string, string>>({})
  const [owner, setOwner] = useState<Json>(null)
  const [duplicating, setDuplicating] = useState(false)
  const duplicateRequest = useRef<string | null>(null)
  const stages = templateStages(source)
  const active = stages.find((stage) => stage.id === selected) ?? stages.at(0)
  const activeId = text(active?.id)
  const stageValues = record(record(working.stages)[activeId])
  const structural = source.can_edit_structure === true

  useEffect(() => {
    onDirtyChange(dirty || busy)
    return () => {
      onDirtyChange(false)
    }
  }, [busy, dirty, onDirtyChange])

  async function write(suffix: string, method: 'PUT' | 'PATCH' | 'POST' | 'DELETE', body?: Json) {
    setBusy(true)
    setFailure('')
    setIssues({})
    try {
      const updated = record(await api(path + suffix, method, body))
      if (suffix === '/duplicate') {
        navigate(adminHref('track-collections', text(updated.id)), { persisted: true })
      } else if (method === 'DELETE' && suffix === '') {
        navigate(adminHref('track-collections'), { persisted: true })
      } else {
        setSource(updated)
        edits.accept(editable(updated))
      }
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

  function move(delta: number) {
    const keys = stages.map((stage) => text(stage.id))
    const index = keys.indexOf(activeId)
    const target = index + delta
    if (index >= 0 && target >= 0 && target < keys.length) {
      keys[index] = keys[target]
      keys[target] = activeId
      void write('/itinerary', 'PUT', { stage_ids: keys })
    }
  }

  return (
    <Stack gap={1.5}>
      <EntityHeader
        entity="trackCollection"
        name={text(source.name) || messages.entityList.untitled}
        breadcrumbName={text(source.name)}
        dirty={dirty}
        publication={{ published: source.published === true }}
        relationships={<EditorRelationships resource="track-collections" saved={source} />}
        actions={
          <>
            <Button disabled={busy || dirty} onClick={() => void changePublication()}>
              {source.published ? labels.unpublish : labels.publish}
            </Button>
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
            >
              {source.can_delete !== true && (
                <Typography variant="body2">{labels.deleteDependencies}</Typography>
              )}
            </EditorDeleteAction>
          </>
        }
      />
      <EditorSections
        linked
        indicateDirty
        initialSection="metadata"
        structure={[
          { id: 'metadata', title: labels.metadata, progress: dirty ? 'incomplete' : 'ready' },
          {
            id: 'itinerary',
            title: labels.source,
            progress: stages.length > 0 ? 'ready' : 'missing',
          },
        ]}
      >
        <PanelStack>
          {duplicating && (
            <Panel title={labels.duplicate} formWidth="wide">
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
              <EditorFieldRow>
                <TextField
                  label={labels.templateName}
                  required
                  value={text(working.name)}
                  disabled={busy}
                  error={Boolean(issues.name)}
                  helperText={issues.name}
                  onChange={(event) => {
                    edits.edit(withField(value, ['name'], event.target.value))
                  }}
                  slotProps={{ htmlInput: { 'aria-label': labels.templateName } }}
                />
              </EditorFieldRow>
              {stages.length > 0 && (
                <EditorFieldRow>
                  <TextField
                    select
                    label={labels.routeStage}
                    value={activeId}
                    disabled={busy}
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
                </EditorFieldRow>
              )}
              {activeId &&
                Object.entries(stageFields).map(([field, label]) => {
                  const issue = issues[`stages.${activeId}.${field}`]
                  return (
                    <EditorFieldRow key={field}>
                      <TextField
                        label={label}
                        value={text(stageValues[field])}
                        disabled={busy}
                        error={Boolean(issue)}
                        required={field === 'start' || field === 'end'}
                        helperText={issue}
                        onChange={(event) => {
                          edits.edit(
                            withField(
                              value,
                              ['stages', activeId, field],
                              event.target.value || null,
                            ),
                          )
                        }}
                        slotProps={{ htmlInput: { 'aria-label': label } }}
                      />
                    </EditorFieldRow>
                  )
                })}
              <PersistenceControls
                signature={dirty ? JSON.stringify(value) : ''}
                pending={busy}
                action={labels.saveTemplate}
                invalid={Object.keys(issues).length > 0}
                onSave={async () => {
                  if (dirty) {
                    await write('', 'PATCH', { changes: changes(savedValue, value) })
                  }
                }}
              />
            </Panel>
          </EditorSection>
          <EditorSection sectionId="itinerary" title={labels.source}>
            <Panel formWidth="wide">
              {!structural && <Typography variant="body2">{labels.structureLocked}</Typography>}
              <EditorActionRow>
                <UploadButton
                  label={labels.addStage}
                  accept=".gpx"
                  disabled={!structural || busy || dirty}
                  onFiles={([raw]) =>
                    void encodeRouteFile(raw).then((file) => write('/stages', 'POST', file))
                  }
                />
                {activeId && (
                  <>
                    <UploadButton
                      label={labels.replaceGeometry}
                      accept=".gpx"
                      disabled={!structural || busy || dirty}
                      onFiles={([raw]) =>
                        void encodeRouteFile(raw).then((file) =>
                          write(`/stages/${activeId}/geometry`, 'PUT', file),
                        )
                      }
                    />
                    <Button
                      disabled={!structural || busy || dirty || stages[0]?.id === activeId}
                      onClick={() => {
                        move(-1)
                      }}
                    >
                      {labels.earlier}
                    </Button>
                    <Button
                      disabled={!structural || busy || dirty || stages.at(-1)?.id === activeId}
                      onClick={() => {
                        move(1)
                      }}
                    >
                      {labels.later}
                    </Button>
                    <Button
                      disabled={!structural || busy || dirty}
                      onClick={() => {
                        void remove(`/stages/${activeId}`, text(active?.name), labels.removeStage)
                      }}
                    >
                      {labels.removeStage}
                    </Button>
                  </>
                )}
              </EditorActionRow>
            </Panel>
          </EditorSection>
        </PanelStack>
      </EditorSections>
      {busy && <OperationStatus label={messages.persistence.processing} />}
      {failure && <Alert severity="error">{failure}</Alert>}
    </Stack>
  )
}
