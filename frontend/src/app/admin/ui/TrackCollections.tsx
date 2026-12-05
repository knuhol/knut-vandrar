'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { Fingerprint, List, Route, Waypoints } from 'lucide-react'
import { useAdminNavigate } from './useAdminNavigate'

import { EditorActionRow, EditorDeleteAction } from './EditorActions'
import { EditorFieldRow, EditorReadOnlyFields } from './EditorFieldRow'
import { UnfinishedImports } from './UnfinishedImports'
import { UploadButton } from './UploadButton'
import { EditorComparison } from './EditorComparison'
import {
  CollectionList,
  MasterDetail,
  Panel,
  Panels,
  PanelStack,
  RecordEntry,
  RecordText,
  RecordIcon,
} from './EditorPanels'
import { EditorRecord } from './EditorRecord'
import { EditorSection } from './EditorSection'
import { EditorSections, useEditorSections } from './EditorSections'
import { EditorWorkspace } from './EditorWorkspace'
import { EditorCreation } from './EditorCreation'
import { EditorRelationships } from './EditorRelationships'
import { EntityHeader } from './EntityHeader'
import { EntityList } from './EntityList/EntityList'
import { ReferenceField } from './ReferenceField'
import { useExplicitFieldErrors } from './SectionSave'
import { FieldConflicts } from './FieldConflicts'
import { useEditableRecord } from './useEditableRecord'
import { PersistenceControls, OperationStatus } from './PersistenceControls'
import { confirmAdmin } from '@/admin/confirm'
import { changes, withField } from '@/admin/persistence'
import type { SectionInfo } from '@/admin/editorStructure'
import { api, ApiError } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { adminHref, type TrackSelection } from '@/admin/routes'
import { saveFormShortcut } from '@/admin/shortcuts'
import { record, text, valuesEqual, type Json } from '@/admin/resources'

const labels = messages.trackCollections

function rows(value: Json | undefined) {
  return Array.isArray(value) ? value.map((item) => record(item)) : []
}

function editable(data: Record<string, Json>, review: boolean) {
  return {
    name: data.name ?? '',
    ...(review ? { direction: data.direction } : { attach_trail_id: data.location_id ?? null }),
    stages: Object.fromEntries(
      rows(data.stages).map((stage) => [
        text(stage.source_id || stage.id),
        review
          ? { name: stage.name, stage: stage.stage, start: stage.start, end: stage.end }
          : { name: stage.name },
      ]),
    ),
  } as Record<string, Json>
}

function CollapsedFormError({ sectionId, message }: { sectionId: string; message: string }) {
  const sections = useEditorSections()
  return message && !sections.isExpanded(sectionId) ? (
    <Alert severity="error">{message}</Alert>
  ) : null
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
  const path = selection
    ? `track-collections/${selection.review ? 'reviews/' : ''}${selection.id}`
    : ''
  const read = useCallback(
    async (signal: AbortSignal) => record(await api(path, 'GET', undefined, signal)),
    [path],
  )
  return path ? (
    <EditorRecord key={path} read={read}>
      {(data) => <TrackEditor initial={data} selection={selection} onDirtyChange={onDirtyChange} />}
    </EditorRecord>
  ) : creating ? (
    <TrackEditor onDirtyChange={onDirtyChange} />
  ) : (
    <EntityList resource="track-collections" label={labels.title}>
      <UnfinishedImports />
    </EntityList>
  )
}

function TrackEditor({
  selection,
  initial,
  onDirtyChange,
}: {
  selection?: TrackSelection
  initial?: Record<string, Json>
  onDirtyChange: (dirty: boolean) => void
}) {
  const navigate = useAdminNavigate()
  const [baseline, setBaseline] = useState(initial ?? {})
  const isReview = Boolean(selection?.review)
  const state = useEditableRecord(() => editable(initial ?? {}, isReview))
  const value = record(state.value)
  const merged = {
    ...baseline,
    ...value,
    stages: rows(baseline.stages).map((stage) => ({
      ...stage,
      ...record(record(value.stages)[text(stage.source_id || stage.id)]),
    })),
  }
  const review: Record<string, Json> = isReview ? merged : {}
  const collection: Record<string, Json> = isReview ? {} : merged
  const path = `track-collections/${isReview ? 'reviews/' : ''}${selection?.id ?? ''}`
  const lock = useRef(false)
  const [selected, setSelected] = useState(() => {
    const stages = rows(initial?.stages)
    return text(
      selection?.review
        ? (stages.find((stage) => !stage.reviewed) ?? stages.at(0))?.source_id
        : stages.at(0)?.id,
    )
  })
  const attachTrail = value.attach_trail_id
  const [operation, setOperation] = useState(messages.persistence.processing)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [commandBusy, setCommandBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors(undefined, form)
  const fieldErrors = validation.issues
  const [sourceChanged, setSourceChanged] = useState(false)

  const stages = rows(review.id ? review.stages : collection.stages)
  const staged = (review.id ? review.staged : collection.staged) === true
  const current = stages.find((stage) => (stage.source_id || stage.id) === selected)
  const errors = Array.isArray(review.errors) ? review.errors : []
  const dirty = !valuesEqual(state.baseline, state.value)
  useEffect(() => {
    onDirtyChange(dirty || busy)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, busy, onDirtyChange])

  async function run(
    action: () => Promise<void>,
    background = false,
    label = messages.persistence.processing,
  ) {
    if (lock.current) {
      return
    }
    lock.current = true
    setOperation(label)
    setBusy(true)
    setCommandBusy(!background)
    validation.clear()
    setError('')
    try {
      await action()
    } catch (error_) {
      if (error_ instanceof ApiError && [409, 422].includes(error_.status)) {
        const mapped = error_.issues.filter(({ path }) => {
          if (path[0] === 'stages') {
            return path.length === 3 && path[2] in record(record(value.stages)[path[1]])
          }
          return path.length === 1 && path[0] in value
        })
        if (!background && mapped.length > 0) {
          const first = mapped[0].path
          if (first[0] === 'stages') {
            setSelected(first[1])
          }
        }
        validation.assign(mapped, !background)
        if (mapped.length > 0 && mapped.length === error_.issues.length) {
          return
        }
      }
      if (error_ instanceof ApiError && error_.status === 412) {
        try {
          const fresh = record(await api(path))
          setSourceChanged(
            (previous) => previous || fresh.source_revision !== baseline.source_revision,
          )
          setBaseline(fresh)
          state.accept(editable(fresh, isReview))
        } catch {
          setError(messages.loadFailed)
          return
        }
      }
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      lock.current = false
      setBusy(false)
      setCommandBusy(false)
    }
  }
  async function remove(path: string, detail: string, subject: string) {
    const target = isReview
      ? `${path}?expected=${encodeURIComponent(text(baseline.revision))}`
      : path
    if (await confirmAdmin('delete', detail, subject)) {
      await run(
        async () => {
          await api(target, 'DELETE')
          onDirtyChange(false)
          navigate(adminHref('track-collections'), { replace: true, persisted: true })
        },
        false,
        messages.persistence.deleting,
      )
    }
  }
  function openReview(data: Record<string, Json>) {
    setBaseline(data)
    state.accept(editable(data, isReview))
    const items = rows(data.stages)
    setSelected(text((items.find((stage) => !stage.reviewed) ?? items.at(0))?.source_id))
  }
  function changeStage(field: string, next: string) {
    state.edit(withField(value, ['stages', selected, field], next))
  }
  async function checkpoint(command: Record<string, Json> = {}) {
    if (state.conflicts.length > 0) {
      throw new Error(messages.persistence.changed)
    }
    const sent = changes(state.baseline, value)
    let next = baseline
    if (sent.length > 0) {
      const context: Record<string, Json> =
        isReview && sent.some(({ path }) => path[0] === 'stages')
          ? { source_revision: baseline.source_revision }
          : {}
      next = record(await api(path, 'PATCH', { changes: sent, context }))
      state.accept(editable(next, isReview), sent)
      setBaseline(next)
      setSourceChanged(false)
    }
    if (command.accept_all || (record(command.stage).reviewed === true && !current?.reviewed)) {
      const stage = rows(next.stages).find((item) => item.source_id === selected)
      next = record(
        await api(path, 'PUT', {
          expected: next,
          accept_all: command.accept_all ?? false,
          ...(stage ? { stage: { ...stage, reviewed: true } } : {}),
        }),
      )
      setBaseline(next)
      state.accept(editable(next, isReview))
    }
    return next
  }
  const signature = dirty ? JSON.stringify(changes(state.baseline, value)) : ''
  const upload = (
    <UploadButton
      label={review.id ? labels.replaceZip : labels.uploadZip}
      accept=".zip"
      disabled={busy}
      help={labels.zipHelp}
      onFiles={([file]) => {
        void run(
          async () => {
            const previous = review.id ? await checkpoint() : undefined
            const suffix = previous
              ? `?draft_id=${text(review.id)}&expected=${encodeURIComponent(text(previous.revision))}`
              : ''
            const saved = record(await api(`track-collections/reviews${suffix}`, 'POST', file))
            if (saved.id === review.id) {
              openReview(saved)
            } else {
              onDirtyChange(false)
              navigate(adminHref('track-collections', 'reviews', text(saved.id)), {
                persisted: true,
              })
            }
          },
          false,
          messages.persistence.uploading,
        )
      }}
    />
  )
  if (!selection) {
    return (
      <EditorCreation entity="trackCollection" title={labels.create} dirty={dirty}>
        <EditorSections linked numbered initialSection="source">
          <EditorSection sectionId="source" title={labels.source}>
            <Panel title={labels.plotaroute} icon={Waypoints} entity="trackCollection">
              {upload}
            </Panel>
          </EditorSection>
        </EditorSections>
        {busy && commandBusy && <OperationStatus label={operation} />}
        {error && <Alert severity="error">{error}</Alert>}
      </EditorCreation>
    )
  }

  const remaining = stages.filter((stage) => !stage.reviewed)
  const reviewHint =
    !current || errors.length > 0 || remaining.length > 0
      ? !current
        ? messages.persistence.chooseStage
        : messages.persistence.reviewStages
      : undefined
  const canAttach = !collection.hike_id && !collection.location_id && Boolean(collection.direction)
  const canDelete = isReview || collection.can_delete === true
  async function toggleTrailAssignment() {
    if (attachTrail && !(await confirmAdmin('detachTrail', labels.detachTrailConfirmation))) {
      return
    }
    state.edit({ ...value, attach_trail_id: attachTrail ? null : collection.location_id })
  }
  const mainSection: SectionInfo = isReview
    ? {
        id: 'review',
        title: labels.review,
        progress: stages.length === 0 ? 'missing' : reviewHint ? 'incomplete' : 'ready',
        summary: staged
          ? labels.reviewProgress
              .replace('{reviewed}', text(stages.length - remaining.length))
              .replace('{total}', text(stages.length))
          : undefined,
      }
    : { id: 'template', title: labels.template, progress: 'ready' }
  const structure: SectionInfo[] = [mainSection]
  if (isReview) {
    structure.push({
      id: 'source',
      title: labels.source,
      progress: errors.length > 0 ? 'incomplete' : 'ready',
    })
  }
  function saveCheckpoint(explicit: boolean) {
    return run(async () => {
      await checkpoint()
    }, !explicit)
  }
  function stageInput(key: 'name' | 'stage' | 'start' | 'end', label: string, comparison = false) {
    const field = `stages.${selected}.${key}`
    const fieldControl = (
      <TextField
        disabled={commandBusy}
        data-field={field}
        error={Boolean(fieldErrors[field])}
        helperText={fieldErrors[field]}
        label={label}
        slotProps={{
          inputLabel: { required: key === 'name' },
          htmlInput: { 'aria-required': key === 'name' || undefined },
        }}
        value={text(current?.[key])}
        onChange={(event) => {
          changeStage(key, event.target.value)
        }}
      />
    )
    return comparison ? fieldControl : <EditorFieldRow>{fieldControl}</EditorFieldRow>
  }
  const identityDirty = ['name', 'direction', 'attach_trail_id'].some(
    (field) => !valuesEqual(value[field], record(state.baseline)[field]),
  )
  const stageDirty = !valuesEqual(
    record(value.stages)[selected],
    record(record(state.baseline).stages)[selected],
  )
  const identity = (
    <Panel
      title={labels.templateIdentity}
      dirty={identityDirty}
      formWidth="medium"
      icon={Fingerprint}
      entity="trackCollection"
    >
      <EditorFieldRow>
        <TextField
          disabled={commandBusy}
          data-field="name"
          error={Boolean(fieldErrors.name)}
          helperText={fieldErrors.name}
          label={labels.templateName}
          slotProps={{ inputLabel: { required: true }, htmlInput: { 'aria-required': true } }}
          value={text((isReview ? review : collection).name)}
          onChange={(event) => {
            const name = event.target.value
            state.edit({ ...value, name })
          }}
        />
      </EditorFieldRow>
      {isReview ? (
        <EditorFieldRow>
          <TextField
            select
            disabled={commandBusy}
            data-field="direction"
            error={Boolean(fieldErrors.direction)}
            helperText={fieldErrors.direction}
            label={labels.direction}
            value={text(review.direction)}
            onChange={(event) => {
              state.edit({ ...value, direction: event.target.value })
            }}
          >
            <MenuItem value="forward">{labels.forward}</MenuItem>
            <MenuItem value="backward">{labels.backward}</MenuItem>
          </TextField>
        </EditorFieldRow>
      ) : (
        <>
          {(collection.direction === 'forward' || collection.direction === 'backward') && (
            <EditorReadOnlyFields
              rows={[{ label: labels.direction, value: labels[collection.direction] }]}
            />
          )}
          {canAttach && (
            <EditorFieldRow>
              <ReferenceField
                resource="locations"
                value={attachTrail}
                required={false}
                label={labels.attachTrail}
                onChange={(next) => {
                  state.edit({ ...value, attach_trail_id: next })
                }}
              />
            </EditorFieldRow>
          )}
          {collection.location_id && (
            <EditorActionRow inline>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => {
                  void toggleTrailAssignment()
                }}
              >
                {attachTrail ? labels.detachTrail : labels.restoreTrailAssignment}
              </Button>
            </EditorActionRow>
          )}
        </>
      )}
    </Panel>
  )
  const route = (
    <Panel
      title={staged ? labels.routeStage : labels.routeDetails}
      dirty={stageDirty}
      formWidth="medium"
      icon={Route}
      entity="trackCollection"
    >
      {current ? (
        <>
          {stageInput('name', staged ? labels.stageName : labels.routeName)}
          {isReview ? (
            <>
              {staged && stageInput('stage', labels.stageNumber)}
              <EditorComparison
                columns={[labels.start, labels.end]}
                width="medium"
                rows={[
                  {
                    values: [
                      stageInput('start', labels.start, true),
                      stageInput('end', labels.end, true),
                    ],
                  },
                ]}
              />
            </>
          ) : (
            <EditorReadOnlyFields
              rows={[
                ...(staged
                  ? [
                      {
                        label: labels.stageNumber,
                        value: text(current.stage) || messages.notSpecified,
                      },
                    ]
                  : []),
                { label: labels.start, value: text(current.start) || messages.notSpecified },
                { label: labels.end, value: text(current.end) || messages.notSpecified },
              ]}
            />
          )}
        </>
      ) : (
        <Typography color="text.secondary">{messages.editor.noStages}</Typography>
      )}
    </Panel>
  )
  const stageDirectory = staged && stages.length > 0 && (
    <CollectionList title={labels.stagePicker} icon={List} entity="trackCollection">
      {stages.map((stage) => {
        const key = text(stage.source_id || stage.id)
        const hasErrors = Object.keys(fieldErrors).some((path) => path.startsWith(`stages.${key}.`))
        return (
          <RecordEntry
            key={key}
            selected={key === selected}
            disabled={commandBusy}
            dirty={
              !valuesEqual(record(record(state.baseline).stages)[key], record(value.stages)[key])
            }
            onClick={() => {
              setSelected(key)
            }}
          >
            <RecordIcon icon={Route} entity="trackCollection" />
            <RecordText
              primary={
                <>
                  {stage.stage && `${text(stage.stage)} · `}
                  {text(stage.name) || messages.entityList.untitled}
                </>
              }
              secondary={isReview && !stage.reviewed ? labels.unreviewed : undefined}
              invalid={hasErrors}
            />
          </RecordEntry>
        )
      })}
    </CollectionList>
  )
  const reviewActions = (
    <EditorActionRow inline>
      <Button
        variant="outlined"
        disabled={busy || !current}
        onClick={() => {
          void run(async () => {
            const next = await checkpoint({ stage: { ...current, reviewed: true } })
            const remaining = rows(next.stages).find((stage) => !stage.reviewed)
            if (remaining) {
              setSelected(text(remaining.source_id))
            }
          })
        }}
      >
        {staged ? labels.acceptNext : labels.acceptRoute}
      </Button>
      {staged && (
        <Button
          variant="outlined"
          disabled={busy || stages.length === 0}
          onClick={() => {
            void run(async () => {
              await checkpoint({
                accept_all: true,
                ...(current ? { stage: { ...current, reviewed: true } } : {}),
              })
            })
          }}
        >
          {labels.acceptAll}
        </Button>
      )}
    </EditorActionRow>
  )
  const editorForm = (
    <Stack
      component="form"
      ref={form}
      noValidate
      onKeyDown={saveFormShortcut}
      onSubmit={(event) => {
        event.preventDefault()
        if (!isReview && !busy && state.conflicts.length === 0) {
          void saveCheckpoint(true)
        }
      }}
    >
      <Stack gap={1}>
        {stageDirectory ? (
          <PanelStack>
            {identity}
            <MasterDetail detailWidth="medium">
              {stageDirectory}
              {route}
            </MasterDetail>
          </PanelStack>
        ) : (
          <Panels>
            {identity}
            {route}
          </Panels>
        )}
        <FieldConflicts state={state} resolve={state.resolve} />
        {sourceChanged && <Alert severity="warning">{labels.reviewSourceChanged}</Alert>}
      </Stack>
      <PersistenceControls
        automatic={isReview && !sourceChanged}
        pending={busy && !commandBusy}
        blocked={busy || state.conflicts.length > 0}
        failure={error}
        invalid={Object.keys(fieldErrors).length > 0}
        signature={signature}
        onSave={saveCheckpoint}
        action={isReview ? labels.saveReview : labels.saveTemplate}
        submit={!isReview}
        secondaryActions={isReview ? reviewActions : undefined}
      />
    </Stack>
  )
  return (
    <EditorWorkspace entity="trackCollection">
      <EditorSections
        linked
        sequentialNavigation
        indicateDirty
        structure={structure}
        initialSection={mainSection.id}
      >
        {(sections) => (
          <>
            <EntityHeader
              entity="trackCollection"
              name={text(baseline.name) || labels.title}
              breadcrumbName={text(baseline.name)}
              publication={isReview ? { published: false } : undefined}
              dirty={dirty}
              relationships={
                !isReview && <EditorRelationships resource="track-collections" saved={baseline} />
              }
              actions={
                <>
                  {isReview && (
                    <Stack id="finish" gap={0.5} alignItems="flex-start">
                      <Button
                        variant="contained"
                        disabled={
                          busy ||
                          errors.length > 0 ||
                          stages.length === 0 ||
                          stages.some((stage) => !stage.reviewed)
                        }
                        onClick={() => {
                          void run(async () => {
                            const expected = await checkpoint()
                            const finished = record(
                              await api(
                                `track-collections/reviews/${text(review.id)}/finish`,
                                'POST',
                                expected,
                              ),
                            )
                            onDirtyChange(false)
                            navigate(adminHref('track-collections', text(finished.id)), {
                              persisted: true,
                            })
                          })
                        }}
                      >
                        {labels.finish}
                      </Button>
                      {reviewHint && (
                        <Typography variant="caption" color="text.secondary">
                          {reviewHint}
                        </Typography>
                      )}
                    </Stack>
                  )}
                  {canDelete ? (
                    <EditorDeleteAction
                      label={isReview ? labels.deleteReview : labels.deleteCollection}
                      disabled={busy}
                      onDelete={() => {
                        if (isReview) {
                          void remove(
                            'track-collections/reviews/' + text(review.id),
                            labels.confirmDeleteReview.replace('{name}', text(review.name)),
                            messages.deletionSubjects.review,
                          )
                        } else {
                          void remove(
                            'track-collections/' + text(collection.id),
                            labels.confirmDelete.replace('{name}', text(collection.name)),
                            messages.deletionSubjects.collection,
                          )
                        }
                      }}
                    />
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      {labels.deleteDependencies}
                    </Typography>
                  )}
                </>
              }
            />
            {busy && commandBusy && <OperationStatus label={operation} />}
            <CollapsedFormError sectionId={mainSection.id} message={error} />
            {sections.map(({ id, title }) => (
              <EditorSection
                key={id}
                sectionId={id}
                title={title}
                nestedDirty={id === mainSection.id && dirty ? true : undefined}
              >
                {id === mainSection.id && editorForm}
                {id === 'source' && (
                  <Panel title={labels.plotaroute} icon={Waypoints} entity="trackCollection">
                    {upload}
                    {errors.length > 0 && (
                      <Alert severity="warning">
                        {labels.invalidStages}
                        <details>
                          <summary>{labels.showIssues}</summary>
                          <ul>
                            {errors.map((issue, index) => (
                              <li key={index}>{text(issue)}</li>
                            ))}
                          </ul>
                        </details>
                      </Alert>
                    )}
                  </Panel>
                )}
              </EditorSection>
            ))}
          </>
        )}
      </EditorSections>
    </EditorWorkspace>
  )
}
