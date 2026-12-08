'use client'

import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { MenuItem, Stack, TextField, Typography } from '@mui/material'
import { IconListCheck } from '@tabler/icons-react'
import { Panel, MasterDetail, RecordEntry, RecordList, RecordText } from './EditorPanels'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { DateTimeField } from './DateTimeField'
import { BulkWandActions } from './BulkWandActions'
import { useExplicitFieldErrors } from './SectionSave'
import { EditorFieldRow, EditorFieldStack, EditorReadOnlyFields } from './EditorFieldRow'
import { EditorCheckbox } from './EditorCheckbox'
import { HikeAutomation, HikeAutomationIndicator } from './HikeAutomationIndicator'
import { ReadError } from './ReadError'
import { useAdminSectionRead } from './EditorSections'
import { EditorSection } from './EditorSection'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import type { WandAction } from '@/admin/hikeAutomation'
import { entityIcons } from '@/admin/entities'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields, fieldChange } from '@/admin/persistence'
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
  blocked = false,
  onDirtyChange,
  onWriteChange,
  hikeZone,
}: {
  path: string
  snapshot?: unknown
  blocked?: boolean
  hikeZone?: string | null
  onWriteChange?: (pending: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const writeGeneration = useRef(0)
  const owner = useContext(DraftOwner)
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors('stage-completion')
  const [loaded, setLoaded] = useState(false)
  const {
    error: initialError,
    setError: setInitialError,
    retry: retryRead,
    revision: readRevision,
  } = useAdminSectionRead('stage-completion', loaded)
  const [stages, setStages] = useState<AdminStage[]>([])
  const [trackId, setTrackId] = useState('')
  const [draft, setDraft] = useState<ReturnType<typeof draftFor>>(draftFor)
  const [mutation, setMutation] = useState<'save' | 'bulk'>()
  const busy = Boolean(mutation)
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
    if ((dirty || busy) && selected) {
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
          setInitialError('')
          acceptStages(result)
        }
      } catch {
        if (active && generation === writeGeneration.current) {
          setInitialError(labels.loadFailed)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, snapshot, readRevision, setInitialError])

  async function save(explicit: boolean, automationOverride?: StageOverride) {
    if (
      !selected ||
      (!automationOverride && (!dirty || !validation.validate(form.current, explicit)))
    ) {
      return
    }
    validation.clear()
    ++writeGeneration.current
    setMutation('save')
    setFeedback(undefined)
    const override: StageOverride = automationOverride ?? {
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
      if (automationOverride) {
        throw error
      }
      if (!validation.report(error, explicit)) {
        setFeedback({
          error: true,
          text: error instanceof Error ? error.message : labels.saveFailed,
        })
      }
    } finally {
      setMutation(undefined)
    }
  }

  async function changeAllStageWands(enabled: boolean) {
    ++writeGeneration.current
    setMutation('bulk')
    setFeedback(undefined)
    try {
      const confirmed = (await api(path + '/automation', 'PUT', { enabled })) as AdminStage[]
      const next = confirmed.find((stage) => stage.track_id === trackId) ?? confirmed.at(0)
      setStages(confirmed)
      setTrackId(next?.track_id ?? '')
      setDraft(draftFor(next))
      validation.clear()
    } finally {
      setMutation(undefined)
    }
  }

  if (!selected) {
    return (
      <>
        <EditorSection
          sectionId="stage-completion"
          title={labels.title}
          disabled
          progress={loaded ? 'inapplicable' : 'unknown'}
          summary={initialError || (loaded ? messages.editor.noStages : messages.loading)}
        />
        {initialError && <ReadError message={initialError} retry={retryRead} />}
      </>
    )
  }

  async function selectValue(nextId: string) {
    if (!dirty || (await confirmAdmin('discard', messages.discardUnsavedChanges))) {
      setTrackId(nextId)
      setDraft(draftFor(stages.find((stage) => stage.track_id === nextId)))
      setFeedback(undefined)
    }
  }
  const availableResult = selected.automatic_source ? selected.automatic_status : selected.status
  const alternatives = {
    ...(selected.recorded_crossing_at ? { recorded: [selected.recorded_crossing_at] } : {}),
    ...(selected.inreach_crossing_at && selected.inreach_source
      ? { [selected.inreach_source]: [selected.inreach_crossing_at] }
      : {}),
    ...(selected.automatic_source === 'completed_hike'
      ? { completed_hike: [labels.statuses.completed] }
      : {}),
  }
  async function changeStageAutomation(_group: string, action: WandAction) {
    if ('enabled' in action) {
      const current = stages.find((stage) => stage.track_id === trackId)
      if (current) {
        await save(true, {
          status: action.enabled ? null : current.status,
          completion_at: action.enabled ? null : (current.completion_at ?? null),
          completion_date:
            action.enabled || current.completion_at ? null : (current.completion_date ?? null),
        })
      }
      return
    }
    const value = alternatives[action.source as keyof typeof alternatives]?.[0]
    await save(true, {
      status: 'completed',
      completion_at: action.source === 'completed_hike' ? null : value,
      completion_date: null,
    })
  }

  return (
    <HikeAutomation.Provider
      value={{
        timeZone: hikeZone ?? undefined,
        blocked: busy || dirty,
        onAction: changeStageAutomation,
        groups: {
          stage_result: {
            fields: ['status', 'completion_at', 'completion_date'],
            potential_sources: ['recorded', 'live', 'mapshare', 'completed_hike'],
            enabled: draft.status === 'automatic',
            source: draft.status === 'automatic' ? (selected.automatic_source ?? null) : 'manual',
            alternatives,
          },
        },
      }}
    >
      <EditorSection
        sectionId="stage-completion"
        title={labels.title}
        {...hikeCountState('stages', stages.length)}
        nestedDirty={dirty}
        automationEnabled={
          draft.status === 'automatic' &&
          stages.length > 0 &&
          stages.every((stage) => !stage.override.status)
        }
      >
        <Stack gap={1.5}>
          <BulkWandActions
            scope="stages"
            states={stages.map((stage) => stage.override.status === null)}
            blocked={dirty || busy || blocked}
            dirty={dirty}
            apply={changeAllStageWands}
          />
          <Stack
            component="form"
            data-admin-save-pending={busy || undefined}
            ref={form}
            noValidate
            spacing={2}
            onSubmit={(event) => {
              event.preventDefault()
              void save(true)
            }}
          >
            <MasterDetail detailWidth="standard">
              <Panel title={messages.hikeEditor.itinerary} icon={entityIcons.trackCollection}>
                <RecordList>
                  {stages.map((stage, index) => (
                    <RecordEntry
                      dirty={Boolean(dirty && stage.track_id === trackId)}
                      key={stage.track_id}
                      selected={stage.track_id === trackId}
                      disabled={busy}
                      aria-label={labels.stage + ' ' + (stage.number || String(index + 1))}
                      onClick={() => {
                        if (stage.track_id !== trackId) {
                          void selectValue(stage.track_id)
                        }
                      }}
                    >
                      <Typography>{index + 1}</Typography>
                      <RecordText
                        primary={stage.label}
                        secondary={
                          labels.statuses[stage.status] + ' ' + (stage.completion_date ?? '')
                        }
                      />
                    </RecordEntry>
                  ))}
                </RecordList>
              </Panel>
              <Panel
                dirty={Boolean(dirty)}
                formWidth="standard"
                title={messages.hikeEditor.stageDetail}
                icon={IconListCheck}
              >
                <Typography>
                  {selected.label ||
                    messages.routeScope.stagePosition.replace(
                      '{position}',
                      String(stages.indexOf(selected) + 1),
                    )}
                </Typography>
                <EditorReadOnlyFields
                  rows={[
                    ...(Number.isFinite(selected.distance_metres)
                      ? [
                          {
                            label: messages.editor.fieldNames.distance_km,
                            value: Number((selected.distance_metres / 1000).toFixed(1)),
                          },
                        ]
                      : []),
                    ...(typeof selected.ascent_metres === 'number'
                      ? [
                          {
                            label: messages.editor.fieldNames.ascent_m,
                            value: Math.round(selected.ascent_metres),
                          },
                        ]
                      : []),
                    {
                      label: labels.automaticResult,
                      value: selected.automatic_at
                        ? adminDateTimeFormatter({
                            timeZone: hikeZone ?? 'UTC',
                            seconds: true,
                          }).format(Date.parse(selected.automatic_at))
                        : (selected.automatic_date ?? labels.automaticDateUnavailable),
                    },
                  ]}
                />
                <EditorFieldStack>
                  <EditorFieldRow
                    controlWidth="medium"
                    labelAdornment={
                      <HikeAutomationIndicator
                        section="stage-completion"
                        field="status"
                        fieldLabel={labels.override}
                      />
                    }
                  >
                    <TextField
                      select
                      {...validation.field('status')}
                      {...fieldChange(draft.status, baseline.status)}
                      label={labels.override}
                      value={draft.status}
                      disabled={busy}

                      onChange={(event) => {
                        const status = event.target.value as Choice
                        setDraft({
                          status,
                          date: status === 'completed' ? (selected.completion_date ?? '') : '',
                          includeTime: status === 'completed' && Boolean(selected.completion_at),
                          timestamp:
                            status === 'completed' ? (selected.completion_at ?? null) : null,
                        })
                      }}
                    >
                      {Object.entries(labels.statuses).map(([value, caption]) => (
                        <MenuItem key={value} value={value}>
                          {value === 'automatic'
                            ? caption.replace('{status}', labels.statuses[availableResult])
                            : caption}
                        </MenuItem>
                      ))}
                    </TextField>
                  </EditorFieldRow>
                  {draft.status === 'completed' && (
                    <EditorCheckbox
                      label={labels.includeTime}
                      checked={draft.includeTime}
                      disabled={busy}
                      onChange={(_, includeTime) => {
                        setDraft({ ...draft, includeTime })
                      }}
                    />
                  )}
                </EditorFieldStack>
                {draft.status === 'completed' &&
                  (draft.includeTime ? (
                    <div
                      data-field="completion_at"
                      {...fieldChange(draft.timestamp, baseline.timestamp)}
                    >
                      <EditorFieldRow
                        labelAdornment={
                          <HikeAutomationIndicator
                            section="stage-completion"
                            field="completion_at"
                            fieldLabel={labels.completionTimestamp}
                          />
                        }
                      >
                        <DateTimeField
                          hikeZone={hikeZone ?? undefined}
                          disabled={busy || hikeZone === null}
                          hint={hikeZone === null ? messages.hikeImport.resolveTimeZone : undefined}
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
                      </EditorFieldRow>
                    </div>
                  ) : (
                    <EditorFieldRow
                      labelAdornment={
                        <HikeAutomationIndicator
                          section="stage-completion"
                          field="completion_date"
                          fieldLabel={labels.completionDate}
                        />
                      }
                    >
                      <TextField
                        type="date"
                        required
                        {...validation.field('completion_date')}
                        {...fieldChange(draft.date, baseline.date)}
                        label={labels.completionDate}
                        value={draft.date}
                        disabled={busy}

                        onChange={(event) => {
                          setDraft({ ...draft, date: event.target.value })
                        }}
                        slotProps={{ inputLabel: { shrink: true } }}
                      />
                    </EditorFieldRow>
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
                  pending={mutation === 'save'}
                  blocked={mutation === 'bulk'}
                  failure={feedback?.error ? feedback.text : undefined}
                  invalid={Object.keys(validation.issues).length > 0}
                  onSave={save}
                  submit
                />{' '}
              </Panel>
            </MasterDetail>
          </Stack>
        </Stack>
      </EditorSection>
    </HikeAutomation.Provider>
  )
}
