'use client'

import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  Box,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { ListChecks, Waypoints } from 'lucide-react'
import { Panel, Panels } from './HikeWorkspace/Panels'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { DateTimeField } from './DateTimeField'
import { useExplicitFieldErrors } from './SectionSave'
import { HikeImportBadge } from './HikeImportBadge'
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
        sx={{ ...nestedRecordSx(Boolean(dirty)), p: 0 }}
        spacing={2}
        onSubmit={(event) => {
          event.preventDefault()
          void save(true)
        }}
      >
        {dirty && <UnsavedBadge />}
        <Panels columns="minmax(0,1.35fr) minmax(0,1fr)">
          <Panel title={messages.hikeEditor.itinerary} icon={Waypoints}>
            <TableContainer sx={{ maxHeight: '52vh' }}>
              <Table
                sx={{
                  '& .MuiTableCell-root': { borderColor: 'divider' },
                  '& .MuiTableCell-stickyHeader': {
                    bgcolor:
                      'color-mix(in srgb, slategray 16%, var(--mui-palette-background-paper))',
                  },
                }}
                size="small"
                stickyHeader
                aria-label={messages.hikeEditor.itinerary}
              >
                <TableHead>
                  <TableRow>
                    {[labels.stage, messages.hikeEditor.segment, messages.hikeEditor.status].map(
                      (label) => (
                        <TableCell key={label}>{label}</TableCell>
                      ),
                    )}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {stages.map((stage, index) => (
                    <TableRow
                      hover
                      selected={stage.track_id === trackId}
                      key={stage.track_id}
                      onClick={() => {
                        if (!busy && stage.track_id !== trackId) {
                          void selectValue(stage.track_id)
                        }
                      }}
                      sx={{ cursor: busy ? 'default' : 'pointer' }}
                    >
                      <TableCell>
                        <Button
                          size="small"
                          variant={stage.track_id === trackId ? 'contained' : 'outlined'}
                          aria-pressed={stage.track_id === trackId}
                          aria-label={labels.stage + ' ' + (stage.number || String(index + 1))}
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation()
                            if (stage.track_id !== trackId) {
                              void selectValue(stage.track_id)
                            }
                          }}
                          sx={{ minWidth: 36 }}
                        >
                          {stage.number || index + 1}
                        </Button>
                      </TableCell>
                      <TableCell>
                        {[stage.start, stage.end].filter(Boolean).join(' → ') || stage.name}
                      </TableCell>
                      <TableCell>
                        {labels.statuses[stage.status]} {stage.completion_date}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Panel>
          <Panel rows title={messages.hikeEditor.stageDetail} icon={ListChecks}>
            <Typography>
              {selected.name || [selected.start, selected.end].filter(Boolean).join(' → ')}
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0,max-content) auto minmax(0,1fr)',
                alignItems: 'center',
                columnGap: 1.5,
                rowGap: 0.75,
              }}
            >
              {Number.isFinite(selected.distance_metres) && (
                <>
                  <Typography variant="body2">{messages.editor.fieldNames.distance_km}</Typography>
                  <Box sx={{ justifySelf: 'end' }}>
                    <HikeImportBadge field="stage_metric" />
                  </Box>
                  <Typography variant="body2">
                    {Number((selected.distance_metres / 1000).toFixed(1))}
                  </Typography>
                </>
              )}
              {typeof selected.ascent_metres === 'number' && (
                <>
                  <Typography variant="body2">{messages.editor.fieldNames.ascent_m}</Typography>
                  <Box sx={{ justifySelf: 'end' }}>
                    <HikeImportBadge field="stage_metric" />
                  </Box>
                  <Typography variant="body2">{Math.round(selected.ascent_metres)}</Typography>
                </>
              )}
              <Typography variant="body2">{labels.automaticResult}</Typography>
              <HikeImportBadge field="automatic_date" />
              <Typography variant="body2">
                {selected.automatic_date ?? labels.automaticDateUnavailable}
              </Typography>
            </Box>
            <Stack gap={1}>
              <TextField
                size="small"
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
                    compact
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
                  size="small"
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
          </Panel>
        </Panels>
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
