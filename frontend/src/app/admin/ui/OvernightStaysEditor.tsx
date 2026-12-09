'use client'

import { useContext, useEffect, useEffectEvent, useState, useRef } from 'react'
import {
  Alert,
  Button,
  MenuItem,
  InputAdornment,
  Radio,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { IconTent, IconMapPin } from '@tabler/icons-react'
import { EditingTextField } from './EditingTextField'
import { editorPanelGap } from './adminFormLayout'
import { EditorFieldRow, EditorFieldStack } from './EditorFieldRow'
import { HikeAutomation, HikeAutomationIndicator } from './HikeAutomationIndicator'
import { Panel, MasterDetail, RecordEntry, RecordList } from './EditorPanels'
import { EditorActionRow } from './EditorActions'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { AccommodationOption } from './AccommodationOption'
import { NumberField } from './NumberField'
import { DateTimeField } from './DateTimeField'
import { BulkWandActions } from './BulkWandActions'
import { useExplicitFieldErrors } from './SectionSave'
import { ReadError } from './ReadError'
import { useAdminSectionRead } from './EditorSections'
import { EditorSection } from './EditorSection'
import { confirmAdmin } from '@/admin/confirm'
import {
  automationAppearance,
  automationForField,
  protectEditedAutomation,
  sectionAutomationEnabled,
  type WandAction,
} from '@/admin/hikeAutomation'
import { acknowledgedFields, changes, fieldAt, fieldChange, type Change } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { api } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { overnightEditor, record, type Json } from '@/admin/resources'
import type { OvernightPoi, OvernightStay, OvernightStayWrite } from '@/api/tracking'

type AutomationRead = { stays: OvernightStay[]; overnight_register: Json }
type AutomationScope =
  { register_choice: WandAction } | { stay_id: string; choices: Record<string, WandAction> }
type PendingAutomation = {
  scope: AutomationScope
  expected_revision: string
  expected_stays: OvernightStay[]
  preview: AutomationRead
}

type Draft = Omit<OvernightStayWrite, 'latitude' | 'longitude' | 'overnight_dates'> & {
  latitude: string
  longitude: string
  firstDate: string
  nights: string
}

function draftFor(stay?: OvernightStay): Draft {
  return {
    name: stay?.name ?? '',
    accommodation_type: stay?.accommodation_type ?? 'tent',
    latitude: stay ? String(stay.latitude) : '',
    longitude: stay ? String(stay.longitude) : '',
    firstDate: stay?.overnight_dates.at(0) ?? stay?.provisional_date ?? '',
    nights: String(Math.max(1, (stay?.night_count ?? 0) + Number(Boolean(stay?.provisional_date)))),
    arrival_at: stay?.arrival_at ?? null,
    departure_at: stay?.departure_at ?? null,
  }
}

function stayAutomation(field: string, label: string) {
  return <HikeAutomationIndicator section="overnight-stays" field={field} fieldLabel={label} />
}

export function OvernightStaysEditor({
  hikeId,
  unavailable = false,
  snapshot,
  onSnapshotSettled,
  revision = '',
  onDirtyChange,
  onWriteChange,
  onSaved,
  onBulkSaved,
  hikeZone,
}: {
  hikeId: string
  unavailable?: boolean
  snapshot?: unknown
  onSnapshotSettled?: (section: 'stays', snapshot: unknown, failure?: string) => void
  revision?: string
  hikeZone?: string | null
  onWriteChange?: (pending: boolean) => void
  onSaved?: () => void
  onBulkSaved?: () => Promise<void>
  onDirtyChange: (dirty: boolean) => void
}) {
  const owner = useContext(DraftOwner)
  const hikeAutomation = useContext(HikeAutomation)
  const creationId = useRef<string>('')
  const writeGeneration = useRef(0)
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors('overnight-stays')
  const path = overnightEditor.path(hikeId)
  const [countKnown, setCountKnown] = useState(false)
  const [reviewed, setReviewed] = useState<unknown>()
  const reviewCurrent = countKnown && reviewed === snapshot
  const {
    error: initialError,
    setError: setInitialError,
    retry: retryRead,
    revision: readRevision,
  } = useAdminSectionRead('overnight-stays', countKnown || unavailable)
  const [registerSnapshot, setRegisterSnapshot] = useState<{ group: Json; baseline: Json }>()
  const registerFromHike = hikeAutomation?.groups.overnight_register
  const [pendingAutomation, setPendingAutomation] = useState<PendingAutomation>()
  const [pendingGroup, setPendingGroup] = useState('')
  const register =
    pendingAutomation?.preview.overnight_register ??
    (registerSnapshot && registerSnapshot.baseline === registerFromHike
      ? registerSnapshot.group
      : registerFromHike)
  const [stays, setStays] = useState<OvernightStay[]>([])
  const [selection, setSelection] = useState<OvernightStay | null>()
  const [draft, setDraft] = useState<Draft>(draftFor)
  const [mutation, setMutation] = useState<'' | 'save' | 'delete' | 'bulk' | 'preview'>('')
  const busy = Boolean(mutation)
  useEffect(() => {
    if (!busy) {
      return
    }
    onWriteChange?.(true)
    return () => onWriteChange?.(false)
  }, [busy, onWriteChange])
  const [error, setError] = useState('')
  const [poiRequest, setPoiRequest] = useState<{ id: string }>()
  const [pois, setPois] = useState<OvernightPoi[]>()
  const [candidateIndex, setCandidateIndex] = useState<number>()
  const candidate =
    pois?.length === 1 ? pois[0] : candidateIndex === undefined ? undefined : pois?.[candidateIndex]
  const hasResults = Boolean(pois && pois.length > 0)
  const snappedSearch = useRef<{ results: OvernightPoi[]; selectedIndex?: number }>(null)
  const [poiError, setPoiError] = useState(false)
  const [snapPending, setSnapPending] = useState(false)
  const selectionCurrent = reviewCurrent && stays.some((stay) => stay.id === selection?.id)
  const displayedStays = pendingAutomation?.preview.stays ?? stays
  const working =
    pendingAutomation?.preview.stays.find((stay) => stay.id === selection?.id) ?? selection
  const baseline = draftFor(selection ?? undefined)
  const editedFields = changes(draftFor(working ?? undefined), draft).map(({ path }) => path[0])
  const scopePending = Boolean(pendingAutomation && !('stay_id' in pendingAutomation.scope))
  const dirty =
    Boolean(pendingAutomation) ||
    (selection !== undefined && (snapPending || editedFields.length > 0))
  const awaitingInput =
    selection !== undefined &&
    (!draft.latitude || !draft.longitude || !draft.firstDate || !draft.nights)

  const selectedGroups = record(selection?.automation as Json | undefined)
  const pendingChoices =
    pendingAutomation?.scope && 'stay_id' in pendingAutomation.scope
      ? pendingAutomation.scope.choices
      : {}
  function wandPending(field: string) {
    const group = automationForField(selectedGroups, field)?.[0]
    return group !== undefined && (pendingGroup === group || Object.hasOwn(pendingChoices, group))
  }
  function fieldPending(field: keyof Draft) {
    return (
      wandPending(field) || fieldChange(draft[field], baseline[field])['data-admin-field-dirty']
    )
  }
  const accommodationDirty =
    snapPending || fieldPending('name') || fieldPending('accommodation_type')
  const detailsDirty =
    snapPending ||
    (['latitude', 'longitude', 'firstDate', 'nights', 'arrival_at', 'departure_at'] as const).some(
      (field) => fieldPending(field),
    )

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  const acceptStays = useEffectEvent((loaded: OvernightStay[]) => {
    setCountKnown(true)
    setReviewed(snapshot)
    setStays(loaded)
    const previous = loaded.find((stay) => stay.id === selection?.id)
    if (
      !selection ||
      !previous ||
      previous.latitude !== selection.latitude ||
      previous.longitude !== selection.longitude
    ) {
      resetPoiSearch()
    }
    if (dirty || busy) {
      return
    }
    const next = previous ?? loaded.find((stay) => stay.provisional_date) ?? loaded.at(0)
    if (selection?.id === next?.id && next) {
      setSelection(next)
      setDraft(draftFor(next))
    } else if (selection !== null) {
      resetSelection(next)
    }
  })

  useEffect(() => {
    if (unavailable) {
      setInitialError('')
      onSnapshotSettled?.('stays', snapshot)
      return
    }
    let active = true
    const generation = writeGeneration.current
    async function load() {
      let failure: string | undefined
      try {
        const result = await api(`${path}/review`)
        if (!Array.isArray(result)) {
          throw new TypeError(messages.loadFailed)
        }
        if (active && generation === writeGeneration.current) {
          setInitialError('')
          acceptStays(result as OvernightStay[])
        }
      } catch {
        if (active && generation === writeGeneration.current) {
          failure = messages.loadFailed
          setInitialError(failure)
        }
      } finally {
        if (active && generation === writeGeneration.current) {
          onSnapshotSettled?.('stays', snapshot, failure)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, unavailable, snapshot, readRevision, setInitialError, onSnapshotSettled])

  useEffect(() => {
    if (unavailable || !poiRequest) {
      return
    }
    const { id } = poiRequest
    let active = true
    async function load() {
      try {
        const result = await api(`${path}/${id}/nearby-pois`)
        if (active) {
          setPois(result as OvernightPoi[])
        }
      } catch {
        if (active) {
          setPoiError(true)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, poiRequest, unavailable])

  function resetPoiSearch() {
    setPoiRequest(undefined)
    setPois(undefined)
    setCandidateIndex(undefined)
    setPoiError(false)
  }

  function restoreSnappedSearch() {
    const search = snappedSearch.current
    if (search) {
      setPois(search.results)
      setCandidateIndex(search.selectedIndex)
      snappedSearch.current = null
    }
  }

  function resetSelection(stay: OvernightStay | null | undefined) {
    validation.clear()
    setPendingAutomation(undefined)
    setPendingGroup('')
    if (stay === null) {
      creationId.current = crypto.randomUUID()
    }
    snappedSearch.current = null
    setSnapPending(false)
    resetPoiSearch()
    setSelection(stay)
    setDraft(draftFor(stay ?? undefined))
    setError('')
  }

  async function select(stay: OvernightStay | null | undefined) {
    if (!dirty || (await confirmAdmin('discard', messages.discardUnsavedChanges))) {
      resetSelection(stay)
    }
  }

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }))
  }

  async function snapToCandidate() {
    if (
      !selectionCurrent ||
      !candidate ||
      !pois ||
      !(await confirmAdmin('snap', messages.overnightSnapConfirmation))
    ) {
      return
    }
    const accommodation = {
      latitude: String(candidate.latitude),
      longitude: String(candidate.longitude),
      accommodation_type: candidate.accommodation_type,
    }
    snappedSearch.current = { results: pois, selectedIndex: candidateIndex }
    setSnapPending(true)
    setDraft((previous) => ({
      ...previous,
      ...accommodation,
      name: candidate.name ?? '',
    }))
    resetPoiSearch()
  }

  function stayValue(stay: OvernightStay): OvernightStayWrite {
    return {
      name: stay.name ?? null,
      latitude: stay.latitude,
      longitude: stay.longitude,
      accommodation_type: stay.accommodation_type,
      arrival_at: stay.arrival_at ?? null,
      departure_at: stay.departure_at ?? null,
      overnight_dates: stay.overnight_dates,
    }
  }

  async function save(explicit: boolean) {
    if (busy) {
      return
    }
    if (pendingAutomation && (scopePending || editedFields.length === 0)) {
      await saveAutomation(pendingAutomation)
      return
    }
    if (!validation.validate(form.current, explicit)) {
      restoreSnappedSearch()
      return
    }
    if (!dirty && !selection?.provisional_date) {
      return
    }
    validation.clear()
    const { firstDate, nights, latitude, longitude, ...details } = draft
    const first = new Date(firstDate)
    const dates = Array.from({ length: Number(nights) }, (_, offset) => {
      const day = new Date(first)
      day.setUTCDate(first.getUTCDate() + offset)
      return day.toISOString().slice(0, 10)
    })
    const payload: OvernightStayWrite = {
      ...details,
      name: details.name?.trim() || null,
      latitude: Number(latitude),
      longitude: Number(longitude),
      overnight_dates: dates,
    }
    if (pendingAutomation && 'stay_id' in pendingAutomation.scope && selection?.id && working) {
      const saved = stayValue(selection)
      const previewed = stayValue(working)
      const known = record(selection.automation as Json)
      const touched = new Set(
        editedFields.flatMap((field) => {
          const group = automationForField(known, field)?.[0]
          return group ? [group] : []
        }),
      )
      const choices = Object.fromEntries(
        Object.entries(pendingAutomation.scope.choices).filter(([group]) => !touched.has(group)),
      )
      const fields = new Map(
        changes(previewed, payload).map(({ path }) => [
          path[0],
          {
            path,
            before: fieldAt(saved, path),
            value: fieldAt(payload, path),
          },
        ]),
      )
      for (const group of touched) {
        const members = record(known[group]).fields
        if (Array.isArray(members)) {
          for (const field of members) {
            if (typeof field === 'string') {
              const path = [field]
              fields.set(field, {
                path,
                before: fieldAt(saved, path),
                value: fieldAt(payload, path),
              })
            }
          }
        }
      }
      await saveAutomation(
        {
          ...pendingAutomation,
          scope: { stay_id: selection.id, choices },
        },
        [...fields.values()],
      )
      return
    }
    ++writeGeneration.current
    setMutation('save')
    setError('')
    try {
      const id = selection?.id
      const result = (
        id
          ? await saveFields(
              draftPath(`${path}/${id}`, owner),
              stayValue(selection),
              payload,
              explicit,
              selection,
              [],
              snapPending ? ['latitude', 'longitude', 'accommodation_type', 'name'] : [],
            )
          : await api(draftPath(path + '?request_id=' + creationId.current, owner), 'POST', payload)
      ) as OvernightStay
      setStays((previous) => [...previous.filter((stay) => stay.id !== result.id), result])
      setSelection(result)
      setDraft((current) => acknowledgedFields(draft, current, draftFor(result)))
      setSnapPending(false)
      snappedSearch.current = null
    } catch (error_) {
      restoreSnappedSearch()
      if (!validation.report(error_, explicit)) {
        setError(error_ instanceof Error ? error_.message : messages.overnightSaveError)
      }
    } finally {
      setMutation('')
    }
  }

  async function remove() {
    if (
      !selection?.id ||
      !(await confirmAdmin(
        'delete',
        messages.overnightDeleteConfirmation.replace(
          '{name}',
          selection.name || selection.overnight_dates.join(', ') || selection.id,
        ),
        messages.deletionSubjects.stay,
      ))
    ) {
      return
    }
    ++writeGeneration.current
    setMutation('delete')
    setError('')
    try {
      const id = selection.id
      await api(`${path}/${id}`, 'DELETE')
      setStays((previous) => previous.filter((stay) => stay.id !== id))
      resetSelection(undefined)
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.deleteFailed)
    } finally {
      setMutation('')
    }
  }

  function acceptAutomation(result: AutomationRead, submitted?: Draft) {
    setStays(result.stays)
    const next = result.stays.find((stay) => stay.id === selection?.id) ?? result.stays.at(0)
    if (next && submitted && next.id === selection?.id) {
      setSelection(next)
      setDraft((current) => acknowledgedFields(submitted, current, draftFor(next)))
      resetPoiSearch()
      setSnapPending(false)
      validation.clear()
    } else if (selection !== null) {
      resetSelection(next)
    }
    if (result.overnight_register && registerFromHike) {
      setRegisterSnapshot({ group: result.overnight_register, baseline: registerFromHike })
    }
    setPendingAutomation(undefined)
  }

  async function previewAutomation(scope: AutomationScope) {
    ++writeGeneration.current
    setMutation('preview')
    setError('')
    try {
      const expected_revision = pendingAutomation?.expected_revision ?? revision
      const expected_stays = pendingAutomation?.expected_stays ?? stays
      const preview = (await api(path + '/automation/preview', 'POST', {
        ...scope,
        expected_revision,
        expected_stays: expected_stays as unknown as Json,
      })) as unknown as AutomationRead
      setPendingAutomation({ scope, expected_revision, expected_stays, preview })
      const stay = preview.stays.find((row) => row.id === selection?.id)
      if (stay) {
        setDraft((current) => acknowledgedFields(draft, current, draftFor(stay)))
      }
    } finally {
      setPendingGroup('')
      setMutation('')
    }
  }

  async function saveAutomation(edit: PendingAutomation, changes: Change[] = []) {
    ++writeGeneration.current
    setMutation('save')
    setError('')
    try {
      const { scope, expected_revision, expected_stays } = edit
      const result = (await api(path + '/automation', 'PATCH', {
        ...scope,
        expected_revision,
        expected_stays: expected_stays as unknown as Json,
        ...(changes.length > 0 ? { fields: { changes } } : {}),
      })) as unknown as AutomationRead
      acceptAutomation(result, 'stay_id' in scope ? draft : undefined)
      onSaved?.()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.overnightSaveError)
    } finally {
      setMutation('')
    }
  }

  async function changeStayAutomation(group: string, action: WandAction) {
    setPendingGroup(group)
    if (group === 'overnight_register') {
      if (!owner || pendingAutomation) {
        await previewAutomation({ register_choice: action })
      } else {
        try {
          await hikeAutomation?.onAction(group, action)
          setRegisterSnapshot(undefined)
        } finally {
          setPendingGroup('')
        }
      }
      return
    }
    if (!selection?.id) {
      setPendingGroup('')
      return
    }
    const choices =
      pendingAutomation && 'stay_id' in pendingAutomation.scope
        ? pendingAutomation.scope.choices
        : {}
    await previewAutomation({ stay_id: selection.id, choices: { ...choices, [group]: action } })
  }

  async function changeAllStayWands(enabled: boolean) {
    ++writeGeneration.current
    setMutation('bulk')
    setError('')
    try {
      const result = await api(path + '/automation', 'PATCH', {
        enabled,
        expected_revision: revision,
        expected_stays: stays as unknown as Json,
      })
      if (!Array.isArray(record(result).stays)) {
        throw new TypeError(messages.loadFailed)
      }
      acceptAutomation(result as unknown as AutomationRead)
      await onBulkSaved?.()
    } finally {
      setMutation('')
    }
  }

  const bulkStates = [
    ...(register ? [automationAppearance(register).enabled] : []),
    ...displayedStays.flatMap((stay) =>
      Object.values(record(stay.automation as Json)).map(
        (group) => automationAppearance(group).enabled,
      ),
    ),
  ]

  if (unavailable) {
    return (
      <EditorSection
        sectionId="overnight-stays"
        title={messages.overnightStays}
        progress="inapplicable"
        summary={messages.editor.overnightCutoff}
        nestedDirty={dirty}
        disabled
      />
    )
  }

  return (
    <HikeAutomation.Provider
      value={{
        timeZone: hikeZone ?? undefined,
        blocked: busy || scopePending || editedFields.length > 0 || snapPending,
        onAction: changeStayAutomation,
        groups: {
          ...hikeAutomation?.groups,
          ...(register ? { overnight_register: register } : {}),
          ...protectEditedAutomation(record(working?.automation as Json | undefined), [
            ...editedFields,
            ...(snapPending ? ['accommodation', 'latitude', 'longitude'] : []),
          ]),
        },
      }}
    >
      <EditorSection
        sectionId="overnight-stays"
        title={messages.overnightStays}
        {...(countKnown ? hikeCountState('overnights', stays.length) : { progress: 'unknown' })}
        nestedDirty={dirty}
        automationEnabled={
          !dirty &&
          countKnown &&
          Boolean(register && automationAppearance(register).enabled) &&
          stays.every((stay) =>
            sectionAutomationEnabled(record(stay.automation as Json), [
              'accommodation',
              'latitude',
              'longitude',
              'firstDate',
              'nights',
              'arrival_at',
              'departure_at',
            ]),
          )
        }
      >
        <Stack spacing={2}>
          <BulkWandActions
            scope="overnightStays"
            states={bulkStates}
            blocked={
              dirty || busy || !reviewCurrent || !revision || Boolean(hikeAutomation?.blocked)
            }
            dirty={dirty}
            apply={changeAllStayWands}
          />
          <MasterDetail detailWidth="medium">
            <Panel
              dirty={scopePending || pendingGroup === 'overnight_register' || undefined}
              title={messages.hikeEditor.stayList}
              icon={IconTent}
              headingAdornment={stayAutomation('stays', messages.hikeEditor.stayList)}
            >
              <Button
                variant="outlined"
                disabled={busy || scopePending || (!countKnown && !error)}
                onClick={() => {
                  void select(null)
                }}
              >
                {messages.overnightAdd}
              </Button>
              {initialError && <ReadError message={initialError} retry={retryRead} />}
              {error && selection === undefined && <Alert severity="error">{error}</Alert>}
              {countKnown && displayedStays.length === 0 && (
                <Typography>{messages.overnightEmpty}</Typography>
              )}
              <RecordList>
                {[...displayedStays]
                  .sort((a, b) =>
                    (a.overnight_dates.at(0) ?? a.provisional_date ?? '').localeCompare(
                      b.overnight_dates.at(0) ?? b.provisional_date ?? '',
                    ),
                  )
                  .map((stay) => (
                    <RecordEntry
                      dirty={scopePending || Boolean(dirty && selection?.id === stay.id)}
                      key={stay.id}
                      wrap
                      selected={selection?.id === stay.id}
                      disabled={busy || scopePending}
                      onClick={() => {
                        void select(stay)
                      }}
                    >
                      {stay.overnight_dates.at(0) ?? stay.provisional_date} ·{' '}
                      <AccommodationOption
                        value={stay.accommodation_type}
                        label={stay.name ?? undefined}
                      />
                      {stay.provisional_date ? ` · ${messages.overnightPresumed}` : ''}
                    </RecordEntry>
                  ))}
              </RecordList>
              {scopePending && pendingAutomation && (
                <PersistenceControls
                  automatic={Boolean(owner)}
                  signature={JSON.stringify(pendingAutomation.scope)}
                  pending={mutation === 'save'}
                  failure={error}
                  action={messages.persistence.saveSection.replace(
                    '{section}',
                    messages.hikeEditor.sections.overnights.toLowerCase(),
                  )}
                  onSave={() => saveAutomation(pendingAutomation)}
                  secondaryActions={
                    <Button
                      disabled={busy}
                      onClick={() => {
                        resetSelection(selection)
                      }}
                    >
                      {messages.persistence.revertWands}
                    </Button>
                  }
                />
              )}
            </Panel>
            <Stack
              component="form"
              inert={scopePending || undefined}
              data-admin-save-pending={busy || undefined}
              ref={form}
              noValidate
              gap={editorPanelGap}
              onSubmit={(event) => {
                event.preventDefault()
                void save(true)
              }}
            >
              {selection !== undefined && (
                <Panel
                  dirty={accommodationDirty}
                  formWidth="medium"
                  title={messages.overnightAccommodation}
                  icon={IconTent}
                >
                  <EditorFieldRow
                    labelAdornment={stayAutomation(
                      'accommodation',
                      messages.overnightAccommodation,
                    )}
                  >
                    <EditingTextField
                      {...validation.field('name')}
                      data-admin-field-dirty={accommodationDirty || undefined}
                      error={Boolean(
                        validation.issues.name || validation.issues.accommodation_type,
                      )}
                      helperText={validation.issues.name || validation.issues.accommodation_type}
                      label={messages.overnightAccommodation}
                      value={draft.name ?? ''}
                      slotProps={{
                        inputLabel: { required: true },
                        htmlInput: {
                          maxLength: overnightEditor.nameLength,
                          'aria-label': messages.overnightName,
                        },
                        input: {
                          startAdornment: (
                            <InputAdornment
                              position="start"
                              sx={{ borderRight: 1, borderColor: 'divider', ml: '-14px' }}
                            >
                              <Select
                                variant="standard"
                                sx={{
                                  width: 40,
                                  height: 40,
                                  '& .MuiSelect-select.MuiSelect-select': {
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    boxSizing: 'border-box',
                                    width: '100%',
                                    height: '100%',
                                    padding: 0,
                                    paddingRight: '0 !important',
                                  },
                                  '& .MuiSelect-icon': { display: 'none' },
                                }}
                                disableUnderline
                                size="small"
                                data-field="accommodation_type"
                                inputProps={{ 'aria-label': messages.overnightKind }}
                                SelectDisplayProps={{ 'aria-required': true }}
                                value={draft.accommodation_type}
                                renderValue={(value) => (
                                  <AccommodationOption value={value} iconOnly />
                                )}
                                onChange={(event) => {
                                  change('accommodation_type', event.target.value)
                                }}
                              >
                                {overnightEditor.types.map((value) => (
                                  <MenuItem key={value} value={value}>
                                    <AccommodationOption value={value} />
                                  </MenuItem>
                                ))}
                              </Select>
                            </InputAdornment>
                          ),
                        },
                      }}
                      onChange={(event) => {
                        change('name', event.target.value)
                      }}
                    />
                  </EditorFieldRow>
                  {selection?.id && (
                    <Stack spacing={1}>
                      {poiRequest && !pois && !poiError && (
                        <Typography role="status">{messages.loading}</Typography>
                      )}
                      {poiError && (
                        <Alert severity="warning">{messages.overnightPoiLoadFailed}</Alert>
                      )}
                      {pois?.length === 0 && <Typography>{messages.overnightNoPois}</Typography>}
                      {pois?.map((poi, index) => (
                        <Stack
                          key={JSON.stringify([
                            poi.latitude,
                            poi.longitude,
                            poi.name,
                            poi.accommodation_type,
                          ])}
                          direction="row"
                          gap={1}
                          flexWrap="wrap"
                          alignItems="center"
                        >
                          {pois.length > 1 && (
                            <Radio
                              size="small"
                              checked={candidateIndex === index}
                              disabled={busy || poi.location_status !== 'land'}
                              onChange={() => {
                                setCandidateIndex(index)
                              }}
                              slotProps={{
                                input: {
                                  name: 'accommodation-poi-' + (selection.id ?? ''),
                                  'aria-label': [
                                    poi.name || messages.overnightTypes[poi.accommodation_type],
                                    messages.overnightPoiDistance.replace(
                                      '{distance}',
                                      String(Math.round(poi.distance_metres)),
                                    ),
                                  ].join(' · '),
                                },
                              }}
                            />
                          )}
                          <Typography
                            sx={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              columnGap: 0.5,
                            }}
                          >
                            {poi.name && `${poi.name} · `}
                            <AccommodationOption value={poi.accommodation_type} /> ·{' '}
                            {messages.overnightPoiDistance.replace(
                              '{distance}',
                              String(Math.round(poi.distance_metres)),
                            )}
                            {poi.location_status !== 'land' && (
                              <>
                                {' '}
                                ·{' '}
                                {poi.location_status === 'water'
                                  ? messages.overnightPoiWater
                                  : messages.overnightPoiUnverified}
                              </>
                            )}
                          </Typography>
                        </Stack>
                      ))}
                    </Stack>
                  )}
                  {selection?.id && !hasResults && (
                    <Button
                      type="button"
                      variant="outlined"
                      disabled={
                        busy || !selectionCurrent || (Boolean(poiRequest) && !pois && !poiError)
                      }
                      onClick={() => {
                        if (selection.id) {
                          snappedSearch.current = null
                          resetPoiSearch()
                          setPoiRequest({ id: selection.id })
                        }
                      }}
                    >
                      {messages.overnightFindPois}
                    </Button>
                  )}
                  {hasResults && (
                    <Button
                      type="button"
                      variant="contained"
                      color="error"
                      disabled={
                        busy ||
                        scopePending ||
                        !selectionCurrent ||
                        candidate?.location_status !== 'land'
                      }
                      onClick={() => {
                        void snapToCandidate()
                      }}
                    >
                      {messages.overnightSnap}
                    </Button>
                  )}
                </Panel>
              )}
              <Panel
                dirty={detailsDirty}
                title={messages.hikeEditor.stayDetail}
                icon={IconMapPin}
                formWidth="medium"
              >
                {selection === undefined ? (
                  <Typography color="text.secondary">{messages.hikeEditor.noSelection}</Typography>
                ) : (
                  <Stack>
                    <Stack spacing={2}>
                      {selection && selection.location_status !== 'land' && (
                        <Alert severity="warning">
                          {selection.location_status === 'water'
                            ? messages.overnightLocationWater
                            : messages.overnightLocationUnverified}
                        </Alert>
                      )}
                      <EditorFieldStack>
                        {(['latitude', 'longitude'] as const).map((field) => {
                          const label =
                            field === 'latitude'
                              ? messages.overnightLatitude
                              : messages.overnightLongitude
                          return (
                            <div
                              key={field}
                              data-field={field}
                              data-admin-field-dirty={fieldPending(field) || undefined}
                            >
                              <EditorFieldRow labelAdornment={stayAutomation(field, label)}>
                                <NumberField
                                  error={validation.issues[field]}
                                  label={label}
                                  value={
                                    draft[field] === ''
                                      ? null
                                      : draft[field] === 'invalid'
                                        ? 'invalid'
                                        : Number(draft[field])
                                  }
                                  required
                                  integer={false}
                                  min={overnightEditor.bounds[field].min}
                                  max={overnightEditor.bounds[field].max}
                                  onChange={(next) => {
                                    change(field, next === null ? '' : String(next))
                                  }}
                                />
                              </EditorFieldRow>
                            </div>
                          )
                        })}
                        <EditorFieldRow
                          labelAdornment={stayAutomation('firstDate', messages.overnightFirstDate)}
                        >
                          <TextField
                            type="date"
                            {...validation.field('overnight_dates')}
                            data-admin-field-dirty={fieldPending('firstDate') || undefined}
                            label={messages.overnightFirstDate}
                            required
                            value={draft.firstDate}
                            slotProps={{
                              inputLabel: { shrink: true },
                              htmlInput: { 'aria-label': messages.overnightFirstDate },
                            }}
                            onChange={(event) => {
                              change('firstDate', event.target.value)
                            }}
                          />
                        </EditorFieldRow>
                        <EditorFieldRow
                          labelAdornment={stayAutomation('nights', messages.overnightCount)}
                        >
                          <TextField
                            type="number"
                            {...validation.field('nights')}
                            data-admin-field-dirty={fieldPending('nights') || undefined}
                            label={messages.overnightCount}
                            required
                            value={draft.nights}
                            slotProps={{
                              htmlInput: {
                                'aria-label': messages.overnightCount,
                                min: 1,
                                max: overnightEditor.maxDates,
                              },
                            }}
                            onChange={(event) => {
                              change('nights', event.target.value)
                            }}
                          />
                        </EditorFieldRow>
                        <div
                          data-field="arrival_at"
                          data-admin-field-dirty={fieldPending('arrival_at') || undefined}
                        >
                          <EditorFieldRow
                            labelAdornment={stayAutomation('arrival_at', messages.overnightArrival)}
                          >
                            <DateTimeField
                              hikeZone={hikeZone ?? undefined}
                              disabled={hikeZone === null}
                              hint={
                                hikeZone === null ? messages.hikeImport.resolveTimeZone : undefined
                              }
                              compact
                              message={validation.issues.arrival_at}

                              onMalformed={(value) => {
                                change('arrival_at', value)
                              }}
                              label={messages.overnightArrival}
                              value={draft.arrival_at ?? null}
                              required={false}
                              onChange={(value) => {
                                change('arrival_at', value)
                              }}
                            />
                          </EditorFieldRow>
                        </div>
                        <div
                          data-field="departure_at"
                          data-admin-field-dirty={fieldPending('departure_at') || undefined}
                        >
                          <EditorFieldRow
                            labelAdornment={stayAutomation(
                              'departure_at',
                              messages.overnightDeparture,
                            )}
                          >
                            <DateTimeField
                              hikeZone={hikeZone ?? undefined}
                              disabled={hikeZone === null}
                              hint={
                                hikeZone === null ? messages.hikeImport.resolveTimeZone : undefined
                              }
                              compact
                              message={validation.issues.departure_at}

                              onMalformed={(value) => {
                                change('departure_at', value)
                              }}
                              label={messages.overnightDeparture}
                              value={draft.departure_at ?? null}
                              required={false}
                              onChange={(value) => {
                                change('departure_at', value)
                              }}
                            />
                          </EditorFieldRow>
                        </div>
                      </EditorFieldStack>
                    </Stack>

                    <PersistenceControls
                      persisted={Boolean(selection?.id)}
                      waiting={awaitingInput ? messages.persistence.waitStay : undefined}
                      automatic={Boolean(owner && !selection?.provisional_date)}
                      signature={
                        !scopePending && dirty
                          ? JSON.stringify([draft, pendingAutomation?.scope])
                          : ''
                      }
                      pending={busy && mutation !== 'bulk'}
                      blocked={scopePending || mutation === 'bulk' || mutation === 'preview'}
                      operation={mutation === 'delete' ? messages.persistence.deleting : undefined}
                      failure={error}
                      invalid={Object.keys(validation.issues).length > 0}
                      action={
                        selection?.provisional_date
                          ? messages.overnightConfirm
                          : messages.persistence.saveStay
                      }
                      onSave={save}
                      secondaryActions={
                        Boolean(pendingAutomation && !scopePending) && (
                          <Button
                            disabled={busy}
                            onClick={() => {
                              resetSelection(selection)
                            }}
                          >
                            {messages.persistence.revertWands}
                          </Button>
                        )
                      }
                      submit
                    />
                    {selection?.id && (
                      <EditorActionRow>
                        <Button
                          color="error"
                          variant="outlined"
                          disabled={busy || dirty}
                          onClick={() => {
                            void remove()
                          }}
                        >
                          {messages.overnightDelete}
                        </Button>
                      </EditorActionRow>
                    )}
                  </Stack>
                )}
              </Panel>
            </Stack>
          </MasterDetail>
        </Stack>
      </EditorSection>
    </HikeAutomation.Provider>
  )
}
