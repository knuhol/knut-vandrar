'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { EditorActionRow, EntityAction } from '../EditorActions/EditorActions'
import { EditorCreation } from '../EditorCreation/EditorCreation'
import { EditorFieldRow } from '../EditorFieldRow/EditorFieldRow'
import { Panel, PanelStack } from '../EditorPanels/EditorPanels'
import { EditorRecord } from '../EditorRecord/EditorRecord'
import { EditorWorkspace } from '../EditorWorkspace/EditorWorkspace'
import {
  TemplatePreparation,
  useTemplatePreparation,
} from '../TemplatePreparation/TemplatePreparation'
import { EditorCheckbox } from '../EditorCheckbox/EditorCheckbox'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import { ShortcutButton } from '../ShortcutButton/ShortcutButton'
import { revealIssues } from '../SectionSave'
import { EditorRelationships } from '../EditorRelationships/EditorRelationships'
import { EditorSection } from '../EditorSection/EditorSection'
import { EditorSections } from '../EditorSections/EditorSections'
import { EntityHeader } from '../EntityHeader/EntityHeader'
import { EntityList } from '../EntityList/EntityList'
import { PersistenceControls } from '../PersistenceControls/PersistenceControls'
import { ReferenceField } from '../ReferenceField/ReferenceField'
import { templateStageLabel, templateStages } from '../RouteScope/RouteScope'
import { StageManagement, type StageWrite } from '../StageManagement/StageManagement'
import { useAdminNavigate } from '../useAdminNavigate'
import { useEditableRecord } from '../useEditableRecord'
import styles from './TrackCollections.module.scss'
import { entityIcons } from '@/admin/entities'
import { adminHref, type TrackSelection } from '@/admin/routes'
import { record, text, type Json } from '@/admin/resources'
import { changes, fieldChange, withField } from '@/admin/persistence'
import { commandEnterShortcut, commandShiftEnterShortcut, isCommandEnter } from '@/admin/shortcuts'
import { entityActionErrors, entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'
import { api, ApiError } from '@/admin/client'

const labels = messages.trackCollections
const createTemplate = entityActionLabel('create', labels.entity)
const stageFields = {
  route_name: labels.routeName,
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

const entityFeedback = {
  publish: messages.persistence.publishing,
  unpublish: messages.persistence.unpublishing,
  delete: messages.persistence.deleting,
  update: messages.persistence.processing,
} as const

type TemplateOperation = keyof typeof entityFeedback | 'save' | 'stage' | 'stage-order'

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
  const preparation = useTemplatePreparation('upload')
  const name = preparation.name
  const [location, setLocation] = useState<Json>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [issues, setIssues] = useState<Record<string, string>>({})
  const requestId = useRef<string | null>(null)
  const dirty = Boolean(name || preparation.file || location)
  useEffect(() => {
    onDirtyChange(dirty || busy)
    return () => {
      onDirtyChange(false)
    }
  }, [busy, dirty, onDirtyChange])

  async function save() {
    const issues = {
      ...(!location && { location_id: messages.persistence.required }),
      ...(preparation.file && preparation.validate()),
      ...(!name.trim() && { name: messages.templatePreparation.nameRequired }),
    }
    setIssues(issues)
    if (Object.keys(issues).length > 0) {
      requestAnimationFrame(() => {
        revealIssues(Object.entries(issues).map(([field, message]) => ({ path: [field], message })))
      })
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
          file: await preparation.encode(),
          orientation: preparation.orientation || null,
        }),
      )
      onDirtyChange(false)
      navigate(adminHref('track-collections', text(row.id)), { persisted: true, replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.issues.length > 0) {
        setIssues(
          Object.fromEntries(error.issues.map(({ path, message }) => [path.join('.'), message])),
        )
        requestAnimationFrame(() => {
          revealIssues(error.issues)
        })
      } else {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorCreation entity="trackCollection" title={createTemplate} dirty={dirty}>
      <PanelStack>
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
                setIssues({})
              }}
              error={Boolean(issues.location_id)}
              helperText={issues.location_id}
            />
          </EditorFieldRow>
          <EditorFieldRow>
            <TextField
              label={labels.templateName}
              {...fieldChange(name, '')}
              value={name}
              required
              data-field="name"
              error={Boolean(issues.name || issues.template_name)}
              helperText={issues.name || issues.template_name}
              onChange={(event) => {
                requestId.current = null
                preparation.setName(event.target.value)
                setIssues({})
              }}
              disabled={busy}
              slotProps={{ htmlInput: { 'aria-label': labels.templateName } }}
            />
          </EditorFieldRow>
        </Panel>
        <TemplatePreparation
          preparation={preparation}
          disabled={busy}
          issues={issues}
          showName={false}
          onChange={() => {
            requestId.current = null
            setIssues({})
          }}
        />
        <PersistenceControls
          persisted={false}
          showMode={false}
          signature={dirty ? 'draft' : ''}
          action={createTemplate}
          mobileAction={createTemplate}
          failure={failure}
          pending={busy}
          invalid={Object.keys(issues).length > 0}
          onSave={save}
        />
      </PanelStack>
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
  const routeNames = Object.values(record(working.stages)).map((stage) =>
    text(record(stage).route_name),
  )
  const sharedName = new Set(routeNames).size <= 1
  const [common, setCommon] = useState(sharedName)
  const [commonInput, setCommonInput] = useState<string>()
  const commonName = commonInput ?? (sharedName ? (routeNames[0] ?? '') : '')
  const commonDraft =
    common && commonInput !== undefined && routeNames.some((name) => name !== commonName)
  const dirty = changes(savedValue, value).length > 0 || commonDraft
  const [orderDirty, setOrderDirty] = useState(false)
  const [selected, setSelected] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const reviewTrigger = useRef<HTMLButtonElement>(null)
  const firstStageInput = useRef<HTMLInputElement>(null)
  const reviewingBefore = useRef(false)
  const [operation, setOperation] = useState<TemplateOperation>()
  const busy = Boolean(operation)
  const metadataLocked = busy || orderDirty
  const [failure, setFailure] = useState('')
  const [actionFailure, setActionFailure] = useState<string[]>([])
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
    onDirtyChange(dirty || busy || orderDirty)
    return () => {
      onDirtyChange(false)
    }
  }, [busy, dirty, onDirtyChange, orderDirty])

  useEffect(() => {
    if (reviewing) {
      firstStageInput.current?.focus()
    } else if (reviewingBefore.current) {
      reviewTrigger.current?.focus()
    }
    reviewingBefore.current = reviewing
  }, [activeId, reviewing])

  async function write(
    feedback: TemplateOperation,
    suffix: string,
    method: 'PUT' | 'PATCH' | 'POST' | 'DELETE',
    body?: Json | (() => Promise<Json>),
  ) {
    const saving = feedback === 'save'
    const submission = edits.begin(saving ? changes(savedValue, value) : [])
    if (!submission) {
      return false
    }
    setOperation(feedback)
    setFailure('')
    setActionFailure([])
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
      if (feedback === 'stage' || feedback === 'stage-order') {
        throw error instanceof Error ? error : new Error(messages.saveFailed)
      }
      if (!saving) {
        setActionFailure(entityActionErrors(error, messages.saveFailed))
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
      } else if (saving) {
        setFailure(error instanceof Error ? error.message : messages.saveFailed)
      }
      if (feedback === 'unpublish' && error instanceof ApiError && error.status === 409) {
        try {
          const saved = record(await api(path))
          setSource(saved)
          submission.acknowledge(editable(saved))
        } catch {
          // Keep the rejection from the attempted operation visible.
        }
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
    if (orderDirty) {
      return false
    }
    if (!dirty) {
      return true
    }
    if (commonDraft && !sharedName && routeNames.some((name) => name && name !== commonName)) {
      const copy = messages.templatePreparation
      const summary = (commonName ? copy.replaceNames : copy.clearNames)
        .replace('{name}', commonName)
        .replace('{count}', String(stages.length))
      if (!(await confirmAdmin('replaceRouteNames', summary))) {
        return false
      }
    }
    const next = commonDraft
      ? stages.reduce(
          (draft, stage) =>
            withField(draft, ['stages', text(stage.id), 'route_name'], commonName || null),
          value,
        )
      : value
    const saved = await write('save', '', 'PATCH', {
      changes: changes(savedValue, next),
      ...(commonDraft && { itinerary_version: source.itinerary_version }),
    })
    if (saved && commonDraft) {
      setCommonInput(undefined)
    }

    return saved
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
      await write(published ? 'unpublish' : 'publish', '/publication', 'PUT', {
        published: !published,
      })
    }
  }

  async function remove(suffix: string, subject: string, description: string) {
    if (await confirmAdmin('delete', description, subject)) {
      await write('delete', suffix, 'DELETE')
    }
  }

  const writeStage: StageWrite = async (suffix, method, body) =>
    (await write('stage', suffix, method, body)) || undefined

  async function saveStageOrder(before: string[], order: string[]) {
    if (!(await write('stage-order', '/itinerary-order', 'PUT', { before, order }))) {
      throw new Error(messages.saveFailed)
    }
  }

  return (
    <EditorWorkspace entity="trackCollection">
      <EditorSections
        header={
          <EntityHeader
            entity="trackCollection"
            name={text(source.name) || messages.entityList.untitled}
            breadcrumbName={text(source.name)}
            dirty={dirty || orderDirty}
            publication={{ published: source.published === true }}
            relationships={<EditorRelationships resource="track-collections" saved={source} />}
            actionErrors={actionFailure}
            actionInformation={[
              source.published === true &&
                source.can_unpublish === false &&
                labels.unpublishDependencies,
              source.can_delete === false && labels.deleteDependencies,
            ]}
            actionProgress={
              operation &&
              operation !== 'save' &&
              operation !== 'stage' &&
              operation !== 'stage-order'
                ? entityFeedback[operation]
                : undefined
            }
            actions={
              <>
                <EntityAction
                  disabled={
                    metadataLocked ||
                    dirty ||
                    (source.published === true && source.can_unpublish !== true)
                  }
                  onClick={() => void changePublication()}
                >
                  {source.published ? labels.unpublish : labels.publish}
                </EntityAction>
                <Button
                  disabled={metadataLocked || dirty}
                  onClick={() => {
                    setDuplicating(!duplicating)
                  }}
                >
                  {labels.duplicate}
                </Button>
                {source.can_promote === true && (
                  <Button
                    disabled={metadataLocked || dirty}
                    onClick={() => void write('update', '/promote', 'POST')}
                  >
                    {labels.promote}
                  </Button>
                )}
                <EntityAction
                  id="danger"
                  variant="outlined"
                  color="error"
                  disabled={metadataLocked || dirty || source.can_delete !== true}
                  onClick={() => {
                    void remove(
                      '',
                      labels.templateName,
                      labels.confirmDelete.replace('{name}', text(source.name)),
                    )
                  }}
                >
                  {labels.deleteCollection}
                </EntityAction>
              </>
            }
          />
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
                  disabled={!owner || metadataLocked}
                  onClick={() => {
                    duplicateRequest.current ??= crypto.randomUUID()
                    void write('update', '/duplicate', 'POST', {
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
                className={styles.editor}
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
                        <Typography variant="subtitle1" className={styles.reviewHeading}>
                          {labels.review.title}
                        </Typography>
                        <Button
                          disabled={metadataLocked}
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
                        disabled={metadataLocked}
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
                    disabled={metadataLocked}
                    error={Boolean(issues.name)}
                    helperText={issues.name}
                    onChange={(event) => {
                      changeField(['name'], event.target.value)
                    }}
                    slotProps={{ htmlInput: { 'aria-label': labels.templateName } }}
                  />
                </EditorFieldRow>
                {activeId && (
                  <>
                    <EditorCheckbox
                      label={messages.templatePreparation.common}
                      checked={common}
                      disabled={metadataLocked}
                      onChange={(_, checked) => {
                        setCommon(checked)
                        setCommonInput(undefined)
                      }}
                    />
                    {common && (
                      <EditorFieldRow>
                        <TextField
                          label={labels.routeName}
                          data-field="common-route-name"
                          {...fieldChange(
                            commonName,
                            routeNames.find((name) => name !== commonName) ?? commonName,
                          )}
                          value={commonName}
                          disabled={metadataLocked}
                          error={Boolean(
                            Object.keys(issues).some((field) => field.endsWith('.route_name')),
                          )}
                          helperText={
                            Object.entries(issues).find(([field]) =>
                              field.endsWith('.route_name'),
                            )?.[1] ?? messages.templatePreparation.commonHelp
                          }
                          slotProps={{ htmlInput: { maxLength: 300 } }}
                          onChange={(event) => {
                            setCommonInput(event.target.value)
                          }}
                        />
                      </EditorFieldRow>
                    )}
                  </>
                )}
                {stages.length > 0 && (
                  <EditorFieldRow>
                    <Stack direction="row" className={styles.stageSelection}>
                      <TextField
                        select
                        label={labels.routeStage}
                        value={activeId}
                        disabled={metadataLocked || reviewing}
                        className={reviewing ? styles.reviewStage : undefined}
                        onChange={(event) => {
                          setSelected(event.target.value)
                        }}
                      >
                        {stages.map((stage) => (
                          <MenuItem key={text(stage.id)} value={text(stage.id)}>
                            {templateStageLabel(stage)}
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
                  Object.entries(stageFields)
                    .filter(([field]) => !common || field !== 'route_name')
                    .map(([field, label]) => {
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
                            inputRef={
                              field === (common ? 'stage' : 'route_name')
                                ? firstStageInput
                                : undefined
                            }
                            value={text(stageValues[field])}
                            disabled={metadataLocked}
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
                  signature={dirty ? JSON.stringify([value, commonInput]) : ''}
                  pending={operation === 'save'}
                  blocked={metadataLocked && operation !== 'save' ? 'reported-elsewhere' : false}
                  reason={orderDirty ? labels.management.saveOrderFirst : undefined}
                  failed={failedSave && Object.keys(issues).length === 0}
                  action={labels.saveTemplate}
                  invalid={Object.keys(issues).length > 0}
                  saveActions={
                    reviewing ? (
                      <>
                        <ShortcutButton
                          shortcut={commandShiftEnterShortcut}
                          disabled={metadataLocked || firstStage}
                          onClick={() => {
                            void reviewMove(-1)
                          }}
                        >
                          {labels.review.previous}
                        </ShortcutButton>
                        <ShortcutButton
                          variant="contained"
                          shortcut={commandEnterShortcut}
                          disabled={metadataLocked}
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
          <EditorSection sectionId="itinerary" title={labels.management.title} dirty={orderDirty}>
            <StageManagement
              stages={stages}
              editable={structural}
              restrictions={restrictions}
              busy={busy}
              dirty={dirty}
              issues={issues}
              orderDirty={orderDirty}
              onOrderDirtyChange={setOrderDirty}
              pending={operation === 'stage'}
              write={writeStage}
              writeOrder={saveStageOrder}
            />
          </EditorSection>
        </PanelStack>
      </EditorSections>
      {failure && <Alert severity="error">{failure}</Alert>}
    </EditorWorkspace>
  )
}
