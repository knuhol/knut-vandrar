'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useList } from '@refinedev/core'
import { DraftBadge } from './DraftBadge'

import { ReferenceField } from './ReferenceField'
import { api } from '@/admin/client'
import { sourceColors } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { adminHref, type TrackSelection } from '@/admin/routes'
import { record, text, valuesEqual, type Json } from '@/admin/resources'

const labels = messages.trackCollections
const categories = ['unattached', 'trail', 'hike'] as const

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
  const [page, setPage] = useState(1)
  const [attachment, setAttachment] = useState<(typeof categories)[number]>('unattached')
  const { result, query } = useList({
    resource: 'track-collections',
    queryOptions: { enabled: !selection },
    filters: [{ field: 'attachment', operator: 'eq', value: attachment }],
    pagination: { currentPage: page, pageSize: 20 },
  })
  const [review, setReview] = useState<Record<string, Json>>({})
  const [collection, setCollection] = useState<Record<string, Json>>({})
  const [baseline, setBaseline] = useState<Record<string, Json>>({})
  const [selected, setSelected] = useState('')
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

  useEffect(() => {
    if (!selection) {
      return
    }
    let current = true
    async function load(target: TrackSelection) {
      try {
        const data = await api(`track-collections/${target.review ? 'reviews/' : ''}${target.id}`)
        if (current) {
          if (target.review) {
            openReview(data)
          } else {
            openCollection(data)
          }
        }
      } catch (error_) {
        if (current) {
          setError(error_ instanceof Error ? error_.message : messages.loadFailed)
        }
      }
    }
    void load(selection)
    return () => {
      current = false
    }
  }, [selection])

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

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} alignItems="center">
        {Boolean(review.id) && <DraftBadge />}
        <Typography variant="h5" component="h1">
          {labels.title}
        </Typography>
      </Stack>
      {(!selection || Boolean(review.id)) && (
        <TextField
          type="file"
          label={review.id ? labels.replaceZip : labels.uploadZip}
          color={sourceColors.planning}
          sx={{
            '& .MuiInputLabel-root:not(.Mui-disabled)': { color: `${sourceColors.planning}.light` },
          }}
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
      )}
      {!selection && (
        <>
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
          <Stack direction="row" spacing={1} flexWrap="wrap">
            {categories.map((category) => (
              <Button
                key={category}
                variant={attachment === category ? 'contained' : 'outlined'}
                aria-pressed={attachment === category}
                onClick={() => {
                  setAttachment(category)
                  setPage(1)
                }}
              >
                {labels.categories[category]}
              </Button>
            ))}
          </Stack>
          {!query.isLoading && !query.error && result.total === 0 && (
            <Typography>{labels.emptyCategory}</Typography>
          )}
          {result.data.map((item) => (
            <Button
              key={text(item.id)}
              disabled={busy}
              data-link-kind="button"
              href={adminHref('track-collections', text(item.id))}
            >
              {text(item.name)}
            </Button>
          ))}
          <Stack direction="row" spacing={1}>
            <Button
              disabled={page === 1}
              onClick={() => {
                setPage(page - 1)
              }}
            >
              {messages.previous}
            </Button>
            <Button
              disabled={page * 20 >= (result.total ?? 0)}
              onClick={() => {
                setPage(page + 1)
              }}
            >
              {messages.next}
            </Button>
          </Stack>
        </>
      )}
      {(review.id || collection.id) && (
        <>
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
        </>
      )}
      {selection && (
        <Button variant="outlined" data-link-kind="button" href={adminHref('track-collections')}>
          {labels.backToCollections}
        </Button>
      )}
      {(error || query.error) && <Alert severity="error">{error || query.error?.message}</Alert>}
    </Stack>
  )
}
