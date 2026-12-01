'use client'

import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { EditorRecord } from './EditorRecord'
import { EditorGroup } from './EditorGroup'
import { EditorRelationships } from './EditorRelationships'
import { EntityHeader } from './EntityHeader'
import { EntityList } from './EntityList/EntityList'
import { ReferenceField } from './ReferenceField'
import { api } from '@/admin/client'
import { sourceLabelSx } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { adminHref, type TrackSelection } from '@/admin/routes'
import { record, text, valuesEqual, type Json } from '@/admin/resources'

const labels = messages.trackCollections

function rows(value: Json | undefined) {
  return Array.isArray(value) ? value.map((item) => record(item)) : []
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
  const [review, setReview] = useState<Record<string, Json>>(
    selection?.review && initial ? initial : {},
  )
  const [collection, setCollection] = useState<Record<string, Json>>(
    !selection?.review && initial ? initial : {},
  )
  const [baseline, setBaseline] = useState<Record<string, Json>>(initial ?? {})
  const [selected, setSelected] = useState(() => {
    const stages = rows(initial?.stages)
    return text(
      selection?.review
        ? (stages.find((stage) => !stage.reviewed) ?? stages.at(0))?.source_id
        : stages.at(0)?.id,
    )
  })
  const [attachTrail, setAttachTrail] = useState<Json>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stages = rows(review.id ? review.stages : collection.stages)
  const staged = (review.id ? review.staged : collection.staged) === true
  const current = stages.find((stage) => (stage.source_id || stage.id) === selected)
  const errors = Array.isArray(review.errors) ? review.errors : []
  const dirty = Boolean(attachTrail) || !valuesEqual(review.id ? review : collection, baseline)
  useEffect(() => {
    onDirtyChange(dirty)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }
  function openReview(value: Json) {
    const data = record(value)
    const items = rows(data.stages)
    setCollection({})
    setReview(data)
    setBaseline(data)
    setSelected(text((items.find((stage) => !stage.reviewed) ?? items.at(0))?.source_id))
  }
  function openCollection(value: Json) {
    const data = record(value)
    setReview({})
    setCollection(data)
    setBaseline(data)
    setAttachTrail(null)
    setSelected(text(rows(data.stages)[0]?.id))
  }
  function changeStage(field: string, value: string) {
    const next = stages.map((stage) =>
      (stage.source_id || stage.id) === selected ? { ...stage, [field]: value } : stage,
    )
    if (review.id) {
      setReview({ ...review, stages: next })
    } else {
      setCollection({ ...collection, stages: next })
    }
  }
  async function checkpoint(changes: Record<string, Json>) {
    const next = record(
      await api(`track-collections/reviews/${text(review.id)}`, 'PUT', {
        name: review.name,
        direction: review.direction,
        ...changes,
      }),
    )
    setReview(next)
    setBaseline(next)
    return next
  }

  function selectStage(next: string) {
    if (review.id && current) {
      void run(async () => {
        await checkpoint({ stage: current })
        setSelected(next)
      })
    } else {
      setSelected(next)
    }
  }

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
          void run(async () => {
            if (review.id) {
              await checkpoint(current ? { stage: current } : {})
            }
            const suffix = review.id ? `?draft_id=${text(review.id)}` : ''
            const saved = record(await api(`track-collections/reviews${suffix}`, 'POST', file))
            if (saved.id === review.id) {
              openReview(saved)
            } else {
              onDirtyChange(false)
              window.location.assign(adminHref('track-collections', 'reviews', text(saved.id)))
            }
          })
        }
      }}
    />
  )
  return (
    <Stack spacing={2}>
      {selection && (
        <EntityHeader
          entity="trackCollection"
          name={text(baseline.name) || labels.title}
          draft={Boolean(review.id)}
          unsaved={dirty}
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
          <TextField
            label={labels.internalName}
            value={text((review.id ? review : collection).name)}
            onChange={(event) => {
              const name = event.target.value
              if (review.id) {
                setReview({ ...review, name })
              } else {
                setCollection({ ...collection, name })
              }
            }}
          />
          {review.id && (
            <TextField
              select
              label={labels.direction}
              value={text(review.direction)}
              onChange={(event) => {
                setReview({ ...review, direction: event.target.value })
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
              disabled={busy}
              onChange={(event) => {
                selectStage(event.target.value)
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
                label={staged ? labels.stageName : labels.routeName}
                value={text(current.name)}
                onChange={(event) => {
                  changeStage('name', event.target.value)
                }}
              />
              {staged && (
                <TextField
                  label={labels.stageNumber}
                  value={text(current.stage)}
                  slotProps={{ input: { readOnly: !review.id } }}
                  onChange={(event) => {
                    changeStage('stage', event.target.value)
                  }}
                />
              )}
              <TextField
                label={labels.start}
                value={text(current.start)}
                slotProps={{ input: { readOnly: !review.id } }}
                onChange={(event) => {
                  changeStage('start', event.target.value)
                }}
              />
              <TextField
                label={labels.end}
                value={text(current.end)}
                slotProps={{ input: { readOnly: !review.id } }}
                onChange={(event) => {
                  changeStage('end', event.target.value)
                }}
              />
            </Stack>
          )}
          {review.id ? (
            <Stack direction="row" spacing={1} flexWrap="wrap">
              <Button
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    await checkpoint({
                      ...(current ? { stage: current } : {}),
                    })
                  })
                }}
              >
                {labels.saveReview}
              </Button>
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
                disabled={
                  busy ||
                  errors.length > 0 ||
                  stages.length === 0 ||
                  stages.some((stage) => !stage.reviewed)
                }
                onClick={() => {
                  void run(async () => {
                    await checkpoint(current ? { stage: { ...current, reviewed: true } } : {})
                    const finished = record(
                      await api(`track-collections/reviews/${text(review.id)}/finish`, 'POST'),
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
                  if (
                    window.confirm(labels.confirmDeleteReview.replace('{name}', text(review.name)))
                  ) {
                    void run(async () => {
                      await api(`track-collections/reviews/${text(review.id)}`, 'DELETE')
                      onDirtyChange(false)
                      window.location.replace(adminHref('track-collections'))
                    })
                  }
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
                  onChange={setAttachTrail}
                />
              )}
              <Button
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    openCollection(
                      await api(`track-collections/${text(collection.id)}`, 'PUT', {
                        name: collection.name,
                        stages: stages.map(({ id, name }) => ({ id, name })),
                        attach_trail_id: attachTrail,
                      }),
                    )
                  })
                }}
              >
                {messages.save}
              </Button>
              {collection.unattached === true && (
                <Button
                  color="error"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(labels.confirmDelete.replace('{name}', text(collection.name)))
                    ) {
                      void run(async () => {
                        await api(`track-collections/${text(collection.id)}`, 'DELETE')
                        onDirtyChange(false)
                        window.location.replace(adminHref('track-collections'))
                      })
                    }
                  }}
                >
                  {labels.deleteCollection}
                </Button>
              )}
            </>
          )}
        </EditorGroup>
      )}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  )
}
