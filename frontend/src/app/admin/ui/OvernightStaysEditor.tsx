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
  sectionAutomationEnabled,
  type WandAction,
} from '@/admin/hikeAutomation'
import { acknowledgedFields, fieldChange } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { api } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { overnightEditor, record, type Json } from '@/admin/resources'
import type { OvernightPoi, OvernightStay, OvernightStayWrite } from '@/api/tracking'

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
  importVersion,
  onDirtyChange,
  onWriteChange,
  onAutomationSaved,
  hikeZone,
}: {
  hikeId: string
  importVersion?: number
  hikeZone?: string | null
  onWriteChange?: (pending: boolean) => void
  onAutomationSaved?: () => void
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
  const {
    error: initialError,
    setError: setInitialError,
    retry: retryRead,
    revision: readRevision,
  } = useAdminSectionRead('overnight-stays', countKnown)
  const [registerSnapshot, setRegisterSnapshot] = useState<{ group: Json; baseline: Json }>()
  const registerFromHike = hikeAutomation?.groups.overnight_register
  const register =
    registerSnapshot && registerSnapshot.baseline === registerFromHike
      ? registerSnapshot.group
      : registerFromHike
  const [stays, setStays] = useState<OvernightStay[]>([])
  const [selection, setSelection] = useState<OvernightStay | null>()
  const [draft, setDraft] = useState<Draft>(draftFor)
  const [mutation, setMutation] = useState<'' | 'save' | 'delete' | 'bulk'>('')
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
  const baseline = draftFor(selection ?? undefined)
  const awaitingInput =
    selection === null && (!draft.latitude || !draft.longitude || !draft.firstDate || !draft.nights)
  const dirty =
    selection !== undefined && (snapPending || JSON.stringify(draft) !== JSON.stringify(baseline))

  const accommodationDirty =
    dirty &&
    (snapPending ||
      draft.name !== baseline.name ||
      draft.accommodation_type !== baseline.accommodation_type)
  const detailsDirty =
    dirty &&
    (snapPending ||
      Object.entries(draft).some(
        ([key, value]) =>
          key !== 'name' && key !== 'accommodation_type' && value !== baseline[key as keyof Draft],
      ))

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  const acceptStays = useEffectEvent((loaded: OvernightStay[]) => {
    setCountKnown(true)
    if (dirty || busy) {
      // Retain the selected record's baseline for a conditional save.
      setStays(
        selection ? [...loaded.filter((stay) => stay.id !== selection.id), selection] : loaded,
      )
      return
    }

    setStays(loaded)
    const previous = loaded.find((stay) => stay.id === selection?.id)
    const next = previous ?? loaded.find((stay) => stay.provisional_date) ?? loaded.at(0)
    if (selection?.id === next?.id && next) {
      setSelection(next)
      setDraft(draftFor(next))
    } else if (selection !== null) {
      resetSelection(next)
    }
  })

  useEffect(() => {
    let active = true
    const generation = writeGeneration.current
    async function load() {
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
          setInitialError(messages.loadFailed)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [path, importVersion, readRevision, setInitialError])

  useEffect(() => {
    if (!poiRequest) {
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
  }, [path, poiRequest])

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
    if (!candidate || !pois || !(await confirmAdmin('snap', messages.overnightSnapConfirmation))) {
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

  async function save(explicit: boolean) {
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
    ++writeGeneration.current
    setMutation('save')
    setError('')
    try {
      const id = selection?.id
      const result = (
        id
          ? await saveFields(
              draftPath(`${path}/${id}`, owner),
              {
                name: selection.name ?? null,
                latitude: selection.latitude,
                longitude: selection.longitude,
                accommodation_type: selection.accommodation_type,
                arrival_at: selection.arrival_at ?? null,
                departure_at: selection.departure_at ?? null,
                overnight_dates: selection.overnight_dates,
              },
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

  async function changeStayAutomation(group: string, action: WandAction) {
    if (group === 'overnight_register') {
      await hikeAutomation?.onAction(group, action)
      setRegisterSnapshot(undefined)
      return
    }
    if (!selection?.id) {
      return
    }
    setMutation('save')
    try {
      const updated = (await api(
        `${path}/${selection.id}/automation/${group}`,
        'PUT',
        action,
      )) as OvernightStay
      setStays((current) => current.map((item) => (item.id === updated.id ? updated : item)))
      resetSelection(updated)
    } finally {
      setMutation('')
    }
  }

  async function changeAllStayWands(enabled: boolean) {
    ++writeGeneration.current
    setMutation('bulk')
    setError('')
    try {
      const confirmed = (await api(path + '/automation', 'PUT', { enabled })) as unknown as {
        stays: OvernightStay[]
        overnight_register: Json
      }
      setStays(confirmed.stays)
      const next =
        confirmed.stays.find((stay) => stay.id === selection?.id) ?? confirmed.stays.at(0)
      if (selection !== null) {
        resetSelection(next)
      }
      if (confirmed.overnight_register && registerFromHike) {
        setRegisterSnapshot({ group: confirmed.overnight_register, baseline: registerFromHike })
      }
      onAutomationSaved?.()
    } finally {
      setMutation('')
    }
  }

  const bulkStates = [
    ...(register ? [automationAppearance(register).enabled] : []),
    ...stays.flatMap((stay) =>
      Object.values(record(stay.automation as Json)).map(
        (group) => automationAppearance(group).enabled,
      ),
    ),
  ]

  return (
    <HikeAutomation.Provider
      value={{
        timeZone: hikeZone ?? undefined,
        blocked: busy || dirty,
        onAction: changeStayAutomation,
        groups: {
          ...hikeAutomation?.groups,
          ...(register ? { overnight_register: register } : {}),
          ...record(selection?.automation as Json | undefined),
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
            blocked={dirty || busy || Boolean(hikeAutomation?.blocked)}
            dirty={dirty}
            apply={changeAllStayWands}
          />
          <MasterDetail detailWidth="medium">
            <Panel
              title={messages.hikeEditor.stayList}
              icon={IconTent}
              headingAdornment={stayAutomation('stays', messages.hikeEditor.stayList)}
            >
              <Button
                variant="outlined"
                disabled={busy || (!countKnown && !error)}
                onClick={() => {
                  void select(null)
                }}
              >
                {messages.overnightAdd}
              </Button>
              {initialError && <ReadError message={initialError} retry={retryRead} />}
              {error && selection === undefined && <Alert severity="error">{error}</Alert>}
              {countKnown && stays.length === 0 && (
                <Typography>{messages.overnightEmpty}</Typography>
              )}
              <RecordList>
                {[...stays]
                  .sort((a, b) =>
                    (a.overnight_dates.at(0) ?? a.provisional_date ?? '').localeCompare(
                      b.overnight_dates.at(0) ?? b.provisional_date ?? '',
                    ),
                  )
                  .map((stay) => (
                    <RecordEntry
                      dirty={Boolean(dirty && selection?.id === stay.id)}
                      key={stay.id}
                      wrap
                      selected={selection?.id === stay.id}
                      disabled={busy}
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
            </Panel>
            <Stack
              component="form"
              data-admin-save-pending={mutation === 'save' || undefined}
              ref={form}
              onBlurCapture={
                awaitingInput
                  ? (event) => {
                      validation.validateInput(event.target)
                    }
                  : undefined
              }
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
                      {...fieldChange(
                        [draft.name ?? null, draft.accommodation_type],
                        [baseline.name ?? null, baseline.accommodation_type],
                      )}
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
                      disabled={busy || (Boolean(poiRequest) && !pois && !poiError)}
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
                      disabled={busy || candidate?.location_status !== 'land'}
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
                              {...fieldChange(draft[field], baseline[field])}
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
                            {...fieldChange(draft.firstDate, baseline.firstDate)}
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
                            {...fieldChange(draft.nights, baseline.nights)}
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
                          {...fieldChange(draft.arrival_at, baseline.arrival_at)}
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
                          {...fieldChange(draft.departure_at, baseline.departure_at)}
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
                      signature={dirty ? JSON.stringify(draft) : ''}
                      pending={busy && mutation !== 'bulk'}
                      blocked={mutation === 'bulk'}
                      operation={mutation === 'delete' ? messages.persistence.deleting : undefined}
                      failure={error}
                      invalid={Object.keys(validation.issues).length > 0}
                      action={
                        selection?.provisional_date
                          ? messages.overnightConfirm
                          : messages.persistence.saveStay
                      }
                      onSave={save}
                      submit
                    />
                    {selection?.id && (
                      <EditorActionRow>
                        <Button
                          color="error"
                          variant="outlined"
                          disabled={busy}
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
