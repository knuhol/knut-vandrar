'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { EditorRecord } from './EditorRecord'
import { EditorGroup } from './EditorGroup'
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
import { api, ApiError } from '@/admin/client'
import { sourceLabelSx } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { adminHref, type TrackSelection } from '@/admin/routes'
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

export function TrackCollections({
  selection,
  onDirtyChange,
}: {
  selection?: TrackSelection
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
  ) : (
    <TrackEditor onDirtyChange={onDirtyChange} />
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
      next = record(await api(path, 'PATCH', { changes: sent.map((edit) => ({ ...edit })) }))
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
  return (
    <Stack spacing={2}>
      {busy && commandBusy && <OperationStatus label={operation} />}
      {selection && (
        <EntityHeader
          entity="trackCollection"
          name={text(baseline.name) || labels.title}
          draft={Boolean(review.id)}
          unsaved={dirty}
          persistence={busy ? messages.persistence.saving : messages.persistence.saved}
        />
      )}
      {selection && !selection.review && Boolean(baseline.id) && (
        <EditorRelationships resource="track-collections" saved={baseline} />
      )}
      {!selection ? (
        <EntityList resource="track-collections" label={labels.title} disabled={busy}>
          <details>
            <Typography component="summary" sx={{ cursor: 'pointer', width: 'fit-content' }}>
              {messages.directories.imports}
            </Typography>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {upload}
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
            </Stack>
          </details>
        </EntityList>
      ) : (
        Boolean(review.id) && upload
      )}
      {(review.id || collection.id) && (
        <EditorGroup label="entityDetails">
          <FieldConflicts state={state} resolve={state.resolve} />
          <TextField
            disabled={commandBusy}
            data-field="name"
            error={Boolean(fieldErrors.name)}
            helperText={fieldErrors.name}
            label={labels.internalName}
            value={text((review.id ? review : collection).name)}
            onChange={(event) => {
              const name = event.target.value
              state.edit({ ...value, name })
            }}
          />
          {review.id && (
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
          )}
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
          {staged && stages.length > 0 && (
            <TextField
              select
              label={labels.stagePicker}
              value={selected}
              disabled={commandBusy}
              onChange={(event) => {
                setSelected(event.target.value)
              }}
            >
              {stages.map((stage) => (
                <MenuItem
                  key={text(stage.source_id || stage.id)}
                  value={text(stage.source_id || stage.id)}
                >
                  {stage.stage && `${text(stage.stage)} · `}
                  {text(stage.name)}
                  {review.id && !stage.reviewed && ` · ${labels.unreviewed}`}
                </MenuItem>
              ))}
            </TextField>
          )}
          {current && (
            <Stack spacing={1}>
              <TextField
                disabled={commandBusy}
                data-field={`stages.${selected}.name`}
                error={Boolean(fieldErrors[`stages.${selected}.name`])}
                helperText={fieldErrors[`stages.${selected}.name`]}
                label={staged ? labels.stageName : labels.routeName}
                value={text(current.name)}
                onChange={(event) => {
                  changeStage('name', event.target.value)
                }}
              />
              {staged && (
                <TextField
                  disabled={commandBusy}
                  data-field={`stages.${selected}.stage`}
                  error={Boolean(fieldErrors[`stages.${selected}.stage`])}
                  helperText={fieldErrors[`stages.${selected}.stage`]}
                  label={labels.stageNumber}
                  value={text(current.stage)}
                  slotProps={{ input: { readOnly: !review.id } }}
                  onChange={(event) => {
                    changeStage('stage', event.target.value)
                  }}
                />
              )}
              <TextField
                disabled={commandBusy}
                data-field={`stages.${selected}.start`}
                error={Boolean(fieldErrors[`stages.${selected}.start`])}
                helperText={fieldErrors[`stages.${selected}.start`]}
                label={labels.start}
                value={text(current.start)}
                slotProps={{ input: { readOnly: !review.id } }}
                onChange={(event) => {
                  changeStage('start', event.target.value)
                }}
              />
              <TextField
                disabled={commandBusy}
                data-field={`stages.${selected}.end`}
                error={Boolean(fieldErrors[`stages.${selected}.end`])}
                helperText={fieldErrors[`stages.${selected}.end`]}
                label={labels.end}
                value={text(current.end)}
                slotProps={{ input: { readOnly: !review.id } }}
                onChange={(event) => {
                  changeStage('end', event.target.value)
                }}
              />
            </Stack>
          )}
          <PersistenceControls
            automatic={isReview}
            pending={busy && !commandBusy}
            blocked={busy || state.conflicts.length > 0}
            failure={error}
            invalid={Object.keys(fieldErrors).length > 0}
            signature={signature}
            onSave={(explicit) =>
              run(async () => {
                await checkpoint()
              }, !explicit)
            }
            action={isReview ? labels.saveReview : messages.save}
          />
          {review.id &&
            (!current ||
              stages.length === 0 ||
              errors.length > 0 ||
              stages.some((stage) => !stage.reviewed)) && (
              <Typography variant="caption" color="text.secondary">
                {!current ? messages.persistence.chooseStage : messages.persistence.reviewStages}
              </Typography>
            )}
          {review.id ? (
            <Stack direction="row" spacing={1} flexWrap="wrap">
              <Button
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
                    window.location.replace(adminHref('track-collections', text(finished.id)))
                  })
                }}
              >
                {labels.finish}
              </Button>
              <Button
                color="error"
                disabled={busy}
                onClick={() => {
                  void remove(
                    'track-collections/reviews/' + text(review.id),
                    labels.confirmDeleteReview.replace('{name}', text(review.name)),
                    messages.deletionSubjects.review,
                  )
                }}
              >
                {labels.deleteReview}
              </Button>
            </Stack>
          ) : (
            <>
              {!collection.hike_id && !collection.location_id && collection.direction && (
                <ReferenceField
                  resource="locations"
                  value={attachTrail}
                  required={false}
                  label={labels.attachTrail}
                  onChange={(next) => {
                    state.edit({ ...value, attach_trail_id: next })
                  }}
                />
              )}
              {collection.unattached === true && (
                <Button
                  color="error"
                  disabled={busy}
                  onClick={() => {
                    void remove(
                      'track-collections/' + text(collection.id),
                      labels.confirmDelete.replace('{name}', text(collection.name)),
                      messages.deletionSubjects.collection,
                    )
                  }}
                >
                  {labels.deleteCollection}
                </Button>
              )}
            </>
          )}
        </EditorGroup>
      )}
      {error && !(review.id || collection.id) && <Alert severity="error">{error}</Alert>}
    </Stack>
  )
}
