'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { Fingerprint, Flag, List, Route, Waypoints } from 'lucide-react'

import { EditorActionRow, EditorDeleteAction } from './EditorActions'
import { EditorFieldRow, EditorReadOnlyFields } from './EditorFieldRow'
import { EditorHeading } from './EditorHeading'
import { EditorComparison } from './EditorComparison'
import { DraftBadge } from './DraftBadge'
import { UnsavedBadge } from './UnsavedBadge'
import { CollectionList, MasterDetail, Panel, Panels, RecordEntry } from './EditorPanels'
import { EditorRecord } from './EditorRecord'
import { EditorSection } from './EditorSection'
import { EditorSections, useEditorSections } from './EditorSections'
import { EditorWorkspace } from './EditorWorkspace'
import { EditorCreation } from './EditorCreation'
import { EditorRelationships } from './EditorRelationships'
import { EntityHeader } from './EntityHeader'
import { EntityList } from './EntityList/EntityList'
import { ReferenceField } from './ReferenceField'
import { revealIssues } from './SectionSave'
import { FieldConflicts } from './FieldConflicts'
import { useEditableRecord } from './useEditableRecord'
import { PersistenceControls, OperationStatus } from './PersistenceControls'
import { confirmAdmin } from '@/admin/confirm'
import { changes, withField } from '@/admin/persistence'
import type { SectionInfo } from '@/admin/editorStructure'
import { api, ApiError } from '@/admin/client'
import { sourceLabelSx } from '@/admin/palette'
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
      <EditorActionRow inline>
        <Button href={adminHref('track-collections', 'new') + '#resume-import'}>
          {labels.loadReviews}
        </Button>
      </EditorActionRow>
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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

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
    setFieldErrors({})
    setError('')
    try {
      await action()
    } catch (error_) {
      if (error_ instanceof ApiError && error_.status === 422) {
        setFieldErrors(
          Object.fromEntries(error_.issues.map((issue) => [issue.path.join('.'), issue.message])),
        )
        if (!background && error_.issues.length > 0) {
          const first = error_.issues[0].path
          if (first[0] === 'stages') {
            setSelected(first[1])
          }
          requestAnimationFrame(() => {
            revealIssues(error_.issues)
          })
        }
        if (error_.issues.length > 0) {
          return
        }
      }
      if (error_ instanceof ApiError && error_.status === 412) {
        try {
          const fresh = record(await api(path))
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
    if (await confirmAdmin('delete', detail, subject)) {
      await run(
        async () => {
          await api(path, 'DELETE')
          onDirtyChange(false)
          window.location.replace(adminHref('track-collections'))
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
      next = record(await api(path, 'PATCH', { changes: sent }))
      state.accept(editable(next, isReview), sent)
      setBaseline(next)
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
    <TextField
      type="file"
      label={review.id ? labels.replaceZip : labels.uploadZip}
      sx={sourceLabelSx('planning')}
      disabled={busy}
      helperText={labels.zipHelp}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { accept: '.zip' } }}
      onChange={(event) => {
        const input = event.target as HTMLInputElement
        const file = input.files?.[0]
        input.value = ''
        if (file) {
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
                window.location.assign(adminHref('track-collections', 'reviews', text(saved.id)))
              }
            },
            false,
            messages.persistence.uploading,
          )
        }
      }}
    />
  )
  if (!selection) {
    return (
      <EditorCreation entity="trackCollection" title={labels.create}>
        <EditorSections linked numbered initialSection="source">
          <EditorSection sectionId="source" title={labels.source}>
            <Panel
              title={labels.plotaroute}
              icon={Waypoints}
              entity="trackCollection"
              accentHeading
            >
              <EditorFieldRow stacked>{upload}</EditorFieldRow>
            </Panel>
          </EditorSection>
          <EditorSection sectionId="resume-import" title={labels.loadReviews}>
            <Panel
              title={labels.unfinishedImport}
              icon={Flag}
              entity="trackCollection"
              accentHeading
            >
              <EditorFieldRow>
                <ReferenceField
                  resource="track-collections/reviews"
                  value={null}
                  required={false}
                  label={labels.loadReviews}
                  onChange={(value) => {
                    if (value) {
                      window.location.assign(adminHref('track-collections', 'reviews', text(value)))
                    }
                  }}
                />
              </EditorFieldRow>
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
  const canDelete = isReview || collection.unattached === true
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
        value={text(current?.[key])}
        onChange={(event) => {
          changeStage(key, event.target.value)
        }}
      />
    )
    return comparison ? fieldControl : <EditorFieldRow>{fieldControl}</EditorFieldRow>
  }
  const identity = (
    <Panel
      title={labels.templateIdentity}
      formWidth="medium"
      icon={Fingerprint}
      entity="trackCollection"
      accentHeading
    >
      <EditorFieldRow>
        <TextField
          disabled={commandBusy}
          data-field="name"
          error={Boolean(fieldErrors.name)}
          helperText={fieldErrors.name}
          label={labels.templateName}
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
              compact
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
        </>
      )}
    </Panel>
  )
  const route = (
    <Panel
      title={staged ? labels.routeStage : labels.routeDetails}
      formWidth="medium"
      icon={Route}
      entity="trackCollection"
      accentHeading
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
              compact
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
            <Stack sx={{ minWidth: 0 }}>
              <Typography color={hasErrors ? 'error.light' : undefined} variant="listingName">
                {stage.stage && `${text(stage.stage)} · `}
                {text(stage.name) || messages.entityList.untitled}
              </Typography>
              {isReview && !stage.reviewed && (
                <Typography variant="listingMetadata" color="text.secondary">
                  {labels.unreviewed}
                </Typography>
              )}
            </Stack>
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
      noValidate
      gap={1}
      onKeyDown={saveFormShortcut}
      onSubmit={(event) => {
        event.preventDefault()
        if (!isReview && !busy && state.conflicts.length === 0) {
          void saveCheckpoint(true)
        }
      }}
    >
      {stageDirectory ? (
        <>
          {identity}
          <MasterDetail detailWidth="medium">
            {stageDirectory}
            {route}
          </MasterDetail>
        </>
      ) : (
        <Panels>
          {identity}
          {route}
        </Panels>
      )}
      <FieldConflicts state={state} resolve={state.resolve} />
      <PersistenceControls
        automatic={isReview}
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
    <EditorWorkspace keepSaveDivider>
      <EditorSections
        linked
        sequentialNavigation
        indicateDirty
        structure={structure}
        initialSection={mainSection.id}
      >
        {(sections) => (
          <>
            <EditorHeading
              identity={
                <EntityHeader
                  entity="trackCollection"
                  name={text(baseline.name) || labels.title}
                  compact
                />
              }
              badges={
                <>
                  {isReview && <DraftBadge />}
                  <UnsavedBadge reserved={!dirty} />
                </>
              }
              relationships={
                !isReview && (
                  <EditorRelationships
                    withinHeading
                    resource="track-collections"
                    saved={baseline}
                  />
                )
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
                            window.location.replace(
                              adminHref('track-collections', text(finished.id)),
                            )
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
                  {canDelete && (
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
                dirty={id === mainSection.id && dirty ? true : undefined}
              >
                {id === mainSection.id && editorForm}
                {id === 'source' && (
                  <Panel
                    title={labels.plotaroute}
                    icon={Waypoints}
                    entity="trackCollection"
                    accentHeading
                  >
                    <EditorFieldRow stacked>{upload}</EditorFieldRow>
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
