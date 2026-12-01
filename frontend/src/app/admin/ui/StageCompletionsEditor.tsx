'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'

import { DateTimeField } from './DateTimeField'
import { EditorSection } from './EditorSection'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { api } from '@/admin/client'
import { persistenceFeedbackSx } from '@/admin/palette'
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
}: {
  path: string
  snapshot?: unknown
  onDirtyChange: (dirty: boolean) => void
}) {
  const [loaded, setLoaded] = useState(false)
  const [stages, setStages] = useState<AdminStage[]>([])
  const [trackId, setTrackId] = useState('')
  const [draft, setDraft] = useState<ReturnType<typeof draftFor>>(draftFor)
  const [busy, setBusy] = useState(false)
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
    setStages(result)
    setTrackId(next?.track_id ?? '')
    if (!dirty || next?.track_id !== trackId) {
      setDraft(draftFor(next))
    }
  })

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = (await api(path)) as AdminStage[]
        if (active) {
          acceptStages(result)
        }
      } catch {
        if (active) {
          setFeedback({ error: true, text: labels.loadFailed })
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, snapshot])

  async function save() {
    if (!selected) {
      return
    }
    setBusy(true)
    setFeedback(undefined)
    const override: StageOverride = {
      status: draft.status === 'automatic' ? null : draft.status,
      completion_date:
        draft.status === 'completed' && !draft.includeTime && draft.date ? draft.date : null,
      completion_at: draft.status === 'completed' && draft.includeTime ? draft.timestamp : null,
    }
    try {
      const saved = (await api(`${path}/${selected.track_id}`, 'PUT', override)) as AdminStage
      setStages((current) =>
        current.map((stage) => (stage.track_id === saved.track_id ? saved : stage)),
      )
      setDraft(draftFor(saved))
      setFeedback({ text: labels.saved })
    } catch {
      setFeedback({ error: true, text: labels.saveFailed })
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

  return (
    <EditorSection
      sectionId="stage-completion"
      title={labels.title}
      {...hikeCountState('stages', stages.length)}
      dirty={dirty}
      canFillFromImport
    >
      <Stack
        component="form"
        spacing={2}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <TextField
          select
          label={labels.stage}
          value={trackId}
          disabled={busy}
          onChange={(event) => {
            if (!dirty || window.confirm(messages.discardUnsavedChanges)) {
              const nextId = event.target.value
              setTrackId(nextId)
              setDraft(draftFor(stages.find((stage) => stage.track_id === nextId)))
              setFeedback(undefined)
            }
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
            label={labels.override}
            value={draft.status}
            disabled={busy}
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
                  disabled={busy}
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
            <DateTimeField
              key={trackId}
              label={labels.completionTimestamp}
              value={draft.timestamp}
              disabled={busy}
              required
              onChange={(timestamp) => {
                setDraft({ ...draft, timestamp })
              }}
            />
          ) : (
            <TextField
              type="date"
              label={labels.completionDate}
              value={draft.date}
              disabled={busy}
              onChange={(event) => {
                setDraft({ ...draft, date: event.target.value })
              }}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          ))}
        <Button type="submit" disabled={busy || !dirty}>
          {busy ? messages.working : messages.save}
        </Button>
        {feedback && (
          <Alert
            severity={feedback.error ? 'error' : 'success'}
            sx={persistenceFeedbackSx(feedback.error ? 'failed' : 'saved')}
          >
            {feedback.text}
          </Alert>
        )}
      </Stack>
    </EditorSection>
  )
}
