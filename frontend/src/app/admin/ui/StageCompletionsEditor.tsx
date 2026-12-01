'use client'

import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { DateTimeField } from './DateTimeField'
import { useExplicitFieldErrors } from './SectionSave'
import { UnsavedBadge } from './UnsavedBadge'
import { EditorSection } from './EditorSection'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { nestedRecordSx } from '@/admin/palette'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { api } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import type { AdminStage, StageOverride } from '@/api/tracking'

const labels = messages.stageCompletions
type Choice = keyof typeof labels.statuses

function draftFor(stage?: AdminStage) {
  return {
    status: stage?.override.status ?? 'automatic',
    date: stage?.override.completion_date ?? stage?.completion_date ?? '',
    includeTime: Boolean(stage?.override.completion_at),
    timestamp: stage?.override.completion_at ?? null,
  } as const
}

export function StageCompletionsEditor({
  path,
  snapshot,
  onDirtyChange,
  onWriteChange,
}: {
  path: string
  snapshot?: unknown
  onWriteChange?: (pending: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const writeGeneration = useRef(0)
  const owner = useContext(DraftOwner)
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors('stage-completion')
  const [loaded, setLoaded] = useState(false)
  const [stages, setStages] = useState<AdminStage[]>([])
  const [trackId, setTrackId] = useState('')
  const [draft, setDraft] = useState<ReturnType<typeof draftFor>>(draftFor)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!busy) {
      return
    }
    onWriteChange?.(true)
    return () => onWriteChange?.(false)
  }, [busy, onWriteChange])
  const [feedback, setFeedback] = useState<{ error?: boolean; text: string }>()
  const selected = stages.find((stage) => stage.track_id === trackId)
  const baseline = draftFor(selected)
  const dirty =
    draft.status !== baseline.status ||
    (draft.status === 'completed' &&
      (draft.includeTime !== baseline.includeTime ||
        (draft.includeTime
          ? draft.timestamp !== baseline.timestamp
          : draft.date !== baseline.date)))

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  const acceptStages = useEffectEvent((result: AdminStage[]) => {
    const next = result.find((stage) => stage.track_id === trackId) ?? result.at(0)
    setLoaded(true)
    if (dirty && selected) {
      // Preserve the override the editor actually saw for a later conditional save.
      setStages(
        result.some((stage) => stage.track_id === trackId)
          ? result.map((stage) => (stage.track_id === trackId ? selected : stage))
          : [...result, selected],
      )
      return
    }
    setStages(result)
    setTrackId(next?.track_id ?? '')
    if (!dirty || next?.track_id !== trackId) {
      setDraft(draftFor(next))
    }
  })

  useEffect(() => {
    const generation = writeGeneration.current
    let active = true
    async function load() {
      try {
        const response = await api(path)
        if (!Array.isArray(response)) {
          throw new TypeError(labels.loadFailed)
        }
        const result = response as AdminStage[]
        if (active && generation === writeGeneration.current) {
          acceptStages(result)
        }
      } catch {
        if (active && generation === writeGeneration.current) {
          setFeedback({ error: true, text: labels.loadFailed })
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, snapshot])

  async function save(explicit: boolean) {
    if (!validation.validate(form.current, explicit) || !dirty || !selected) {
      return
    }
    validation.clear()
    ++writeGeneration.current
    setBusy(true)
    setFeedback(undefined)
    const override: StageOverride = {
      status: draft.status === 'automatic' ? null : draft.status,
      completion_date:
        draft.status === 'completed' && !draft.includeTime && draft.date ? draft.date : null,
      completion_at: draft.status === 'completed' && draft.includeTime ? draft.timestamp : null,
    }
    try {
      const saved = (await saveFields(
        draftPath(`${path}/${selected.track_id}`, owner),
        selected.override,
        override,
        explicit,
      )) as AdminStage
      setStages((current) =>
        current.map((stage) => (stage.track_id === saved.track_id ? saved : stage)),
      )
      setDraft((current) => acknowledgedFields(draft, current, draftFor(saved)))
    } catch (error) {
      if (!validation.report(error, explicit)) {
        setFeedback({
          error: true,
          text: error instanceof Error ? error.message : labels.saveFailed,
        })
      }
    } finally {
      setBusy(false)
    }
  }

  if (!selected) {
    return (
      <EditorSection
        sectionId="stage-completion"
        title={labels.title}
        disabled
        progress={loaded ? 'inapplicable' : 'unknown'}
        summary={feedback?.text ?? (loaded ? messages.editor.noStages : messages.loading)}
      />
    )
  }

  async function selectValue(nextId: string) {
    if (!dirty || (await confirmAdmin('discard', messages.discardUnsavedChanges))) {
      setTrackId(nextId)
      setDraft(draftFor(stages.find((stage) => stage.track_id === nextId)))
      setFeedback(undefined)
    }
  }
  return (
    <EditorSection
      sectionId="stage-completion"
      title={labels.title}
      {...hikeCountState('stages', stages.length)}
      nestedDirty={dirty}
      canFillFromImport
    >
      <Stack
        component="form"
        ref={form}
        noValidate
        sx={nestedRecordSx(Boolean(dirty))}
        spacing={2}
        onSubmit={(event) => {
          event.preventDefault()
          void save(true)
        }}
      >
        <UnsavedBadge reserved={!dirty} />
        <TextField
          select
          label={labels.stage}
          value={trackId}
          disabled={busy}

          onChange={(event) => {
            void selectValue(event.target.value)
          }}
        >
          {stages.map((stage) => (
            <MenuItem value={stage.track_id} key={stage.track_id}>
              {[
                stage.name || (stage.number ? `${labels.stage} ${stage.number}` : labels.stage),
                [stage.start, stage.end].filter(Boolean).join(' → '),
                labels.statuses[stage.status],
                stage.completion_date,
              ]
                .filter(Boolean)
                .join(' · ')}
            </MenuItem>
          ))}
        </TextField>
        <Typography variant="body2">
          {labels.automaticResult} · {selected.automatic_date ?? labels.automaticDateUnavailable}
        </Typography>
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={2}>
          <TextField
            select
            {...validation.field('status')}
            label={labels.override}
            value={draft.status}

            onChange={(event) => {
              const status = event.target.value as Choice
              setDraft({
                status,
                date: status === 'completed' ? (selected.completion_date ?? '') : '',
                includeTime: status === 'completed' && Boolean(selected.completion_at),
                timestamp: status === 'completed' ? (selected.completion_at ?? null) : null,
              })
            }}
          >
            {Object.entries(labels.statuses).map(([value, caption]) => (
              <MenuItem key={value} value={value}>
                {caption}
              </MenuItem>
            ))}
          </TextField>
          {draft.status === 'completed' && (
            <FormControlLabel
              label={labels.includeTime}
              control={
                <Checkbox
                  checked={draft.includeTime}

                  onChange={(_, includeTime) => {
                    setDraft({ ...draft, includeTime })
                  }}
                />
              }
            />
          )}
        </Stack>
        {draft.status === 'completed' &&
          (draft.includeTime ? (
            <div data-field="completion_at">
              <DateTimeField
                message={validation.issues.completion_at}
                key={trackId}
                label={labels.completionTimestamp}
                value={draft.timestamp}
                onMalformed={(timestamp) => {
                  setDraft({ ...draft, timestamp })
                }}

                required
                onChange={(timestamp) => {
                  setDraft({ ...draft, timestamp })
                }}
              />
            </div>
          ) : (
            <TextField
              type="date"
              required
              {...validation.field('completion_date')}
              label={labels.completionDate}
              value={draft.date}

              onChange={(event) => {
                setDraft({ ...draft, date: event.target.value })
              }}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          ))}
        <PersistenceControls
          persisted={Boolean(selected)}
          action={messages.persistence.saveStage}
          waiting={
            dirty &&
            draft.status === 'completed' &&
            !(draft.includeTime ? draft.timestamp : draft.date)
              ? messages.persistence.waitStage
              : undefined
          }
          signature={dirty ? JSON.stringify([trackId, draft]) : ''}
          pending={busy}
          failure={feedback?.error ? feedback.text : undefined}
          invalid={Object.keys(validation.issues).length > 0}
          onSave={save}
          submit
        />
      </Stack>
    </EditorSection>
  )
}
