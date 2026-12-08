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
import { record } from '@/admin/resources'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import type { AdminStage, StageOverride } from '@/api/tracking'

const labels = messages.stageCompletions
type Choice = keyof typeof labels.statuses

function draftFor(stage?: AdminStage) {
  return {
    status: stage?.override.status ?? 'automatic',
    date: stage?.completion_date ?? '',
    includeTime: Boolean(stage?.completion_at),
    timestamp: stage?.completion_at ?? null,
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
  const dateChanged =
    draft.includeTime !== baseline.includeTime ||
    (draft.includeTime ? draft.timestamp !== baseline.timestamp : draft.date !== baseline.date)
  const dirty = draft.status !== baseline.status || dateChanged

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
      ...selected.override,
      completion_documented: selected.override.completion_documented ?? false,
      status: draft.status === 'automatic' ? null : draft.status,
      ...(dateChanged && {
        completion_documented: true,
        completion_date: draft.includeTime ? null : draft.date || null,
        completion_at: draft.includeTime ? draft.timestamp : null,
      }),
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
  const statusEditable = Object.hasOwn(selected.automation, 'stage_status')
  const availableResult = selected.automatic_source ? selected.automatic_status : selected.status
  const applicableStates = stages.flatMap((stage) =>
    Object.values(record(stage.automation)).map((group) => record(group).enabled === true),
  )
  async function changeStageAutomation(group: string, action: WandAction) {
    if (!selected) {
      return
    }
    const override = {
      ...selected.override,
      completion_documented: selected.override.completion_documented ?? false,
    }
    if (group === 'stage_status') {
      const status = 'enabled' in action ? (action.enabled ? null : selected.status) : 'completed'
      await save(true, { ...override, status })
      return
    }
    const enabled = 'enabled' in action && action.enabled
    const alternatives = record(record(record(selected.automation).stage_completion).alternatives)
    const values = 'source' in action ? alternatives[action.source] : undefined
    const completionAt =
      Array.isArray(values) && typeof values[1] === 'string'
        ? values[1]
        : (selected.completion_at ?? null)
    await save(true, {
      ...override,
      completion_documented: !enabled,
      completion_at: enabled ? null : completionAt,
      completion_date: enabled || completionAt ? null : (selected.completion_date ?? null),
    })
  }

  return (
    <HikeAutomation.Provider
      value={{
        timeZone: hikeZone ?? undefined,
        blocked: busy || dirty,
        onAction: changeStageAutomation,
        groups: record(selected.automation),
      }}
    >
      <EditorSection
        sectionId="stage-completion"
        title={labels.title}
        {...hikeCountState('stages', stages.length)}
        nestedDirty={dirty}
        automationEnabled={applicableStates.length > 0 && applicableStates.every(Boolean)}
      >
        <Stack gap={1.5}>
          <BulkWandActions
            scope="stages"
            states={applicableStates}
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
                  {statusEditable ? (
                    <EditorFieldRow
                      controlWidth="medium"
                      labelAdornment={
                        <HikeAutomationIndicator
                          section="stage-completion"
                          field="status"
                          fieldLabel={labels.override}
                          resolveLabel={(value) =>
                            value === 'completed' ? labels.statuses.completed : undefined
                          }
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
                          setDraft({ ...draft, status: event.target.value as Choice })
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
                  ) : (
                    <EditorReadOnlyFields
                      rows={[{ label: labels.override, value: labels.statuses.completed }]}
                    />
                  )}
                  <EditorCheckbox
                    label={labels.includeTime}
                    checked={draft.includeTime}
                    disabled={busy}
                    onChange={(_, includeTime) => {
                      setDraft({ ...draft, includeTime })
                    }}
                  />
                </EditorFieldStack>
                {draft.includeTime ? (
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
                        required={false}
                        message={validation.issues.completion_at}
                        key={trackId}
                        label={labels.completionTimestamp}
                        value={draft.timestamp}
                        onMalformed={(timestamp) => {
                          setDraft({ ...draft, timestamp })
                        }}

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
                )}
                <PersistenceControls
                  persisted={Boolean(selected)}
                  action={messages.persistence.saveStage}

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
