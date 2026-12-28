'use client'

import {
  Fragment,
  memo,
  useCallback,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useSearchParams } from 'next/navigation'
import { Alert, Stack } from '@mui/material'
import { useAdminNavigate } from '../useAdminNavigate'
import { EditorFieldset } from '../EditorFieldset/EditorFieldset'
import { EntityAction } from '../EditorActions/EditorActions'
import { editorPanelLayout } from '../EntityEditorPanels'
import { PageLocaleIdentity } from '../PageLocaleIdentity/PageLocaleIdentity'

import { PanelStack } from '../EditorPanels/EditorPanels'
import { EditorWorkspace } from '../EditorWorkspace/EditorWorkspace'
import { HikeAutomation } from '../HikeAutomationIndicator/HikeAutomationIndicator'
import { HikeFields } from '../HikeWorkspace/HikeFields/HikeFields'
import { HikeNavigation } from '../HikeWorkspace/HikeNavigation'
import { confirmLocationPublication } from '../Locations/LocationPublication'
import { LocationNavigation } from '../Locations/LocationNavigation'

import { DraftOwner, PersistenceControls } from '../PersistenceControls/PersistenceControls'
import { EditorCreation } from '../EditorCreation/EditorCreation'
import { EditorRecord } from '../EditorRecord/EditorRecord'
import { useEditorRead } from '../useEditorRead'
import { useTranslationPoll } from '../useTranslationPoll'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'
import { EditorRelationships } from '../EditorRelationships/EditorRelationships'
import { EntityHeader } from '../EntityHeader/EntityHeader'
import { HikeImport, HikeTemplateUpload } from '../HikeImport'
import { HikeDatasets, useHikeDatasets } from '../HikeDatasets'
import { OvernightStaysEditor } from '../OvernightStaysEditor/OvernightStaysEditor'
import { StageCompletionsEditor } from '../StageCompletionsEditor/StageCompletionsEditor'
import { GalleryEditor } from '../GalleryEditor/GalleryEditor'
import { AchievementsEditor } from '../AchievementsEditor/AchievementsEditor'
import { EditorSection } from '../EditorSection/EditorSection'
import { EditorSections } from '../EditorSections/EditorSections'
import { Fields } from '../Fields/Fields'
import { ManagedTranslationScope } from '../ManagedTranslationField/ManagedTranslationField'
import { FieldConflicts } from '../FieldConflicts'
import { SectionSave, invalidFields, revealIssues, type FieldIssue } from '../SectionSave'
import { useEditableRecord } from '../useEditableRecord'
import { useHikeAutomationEdits } from '../useHikeAutomationEdits'
import { LifecycleStatus } from '../LifecycleStatus/LifecycleStatus'
import { confirmHikeSave } from '../HikeWorkspace/confirmHikeSave'
import {
  changesOnlyMetrics,
  creationRequest,
  sectionContext,
  translationFields,
} from './sectionWrite'
import { PolygonUpload, usePolygonUpload } from './PolygonUpload'
import { ResourceImage, useResourceImage } from './ResourceImage'
import { useEditorWriteLock } from './useEditorWriteLock'
import { EDITORIAL_SOURCE_LOCALE } from '@/admin/locales'
import {
  captureSectionTranslations,
  type CaptureTargetEdits,
  hikeTranslationBlockerSection,
  patchWithTranslationConfirmation,
  savedTranslationBlockers,
  translationMessages,
} from '@/admin/managedTranslations'
import {
  hikeWorkspaceSections,
  hikeSectionAliases,
  hikeFieldScopes,
  hikePanelFields,
  type HikeFieldScope,
} from '@/admin/hikeWorkspace'
import { confirmAdmin, confirmAdminWithText } from '@/admin/confirm'
import {
  editorStructure,
  editorFieldSections,
  fieldScopeHasData,
  isFieldSection,
  missingSectionInputs,
  type SectionInfo,
  type TranslationGap,
} from '@/admin/editorStructure'
import { saveFormShortcut } from '@/admin/shortcuts'
import { editorDirectoryContext } from '@/admin/editorNavigation'
import {
  incompleteHikeCoordinates,
  initialHikeSection,
  isHikePublicationField,
} from '@/admin/hikeWorkflow'
import { resourceIdentity } from '@/admin/entities'
import { adminHref } from '@/admin/routes'
import { entityActionErrors, entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'
import { pageLocaleIdentity } from '@/admin/pageLocale'
import { api, ApiError } from '@/admin/client'
import { changes, fieldAt, ownsField, withField, type Change } from '@/admin/persistence'
import {
  automationForField,
  sectionAutomationEnabled,
  type WandAction,
} from '@/admin/hikeAutomation'
import { prepareDraft, prepareWrite, sectionSubmission } from '@/admin/fieldConditions'
import {
  text,
  initialValue,
  record,
  referencesFor,
  editorSchema,
  writeValue,
  valuesEqual,
  type Json,
  type Resource,
} from '@/admin/resources'

const StableGallery = memo(GalleryEditor)
const StableAchievements = memo(AchievementsEditor)
const StableOvernights = memo(OvernightStaysEditor)
const StableStageCompletions = memo(StageCompletionsEditor)
const StableRelationships = memo(EditorRelationships)
type EntityCommand = 'reviewPublication' | 'publish' | 'unpublish' | 'delete' | 'recalculate'
type ReadSection = 'stages' | 'stays'

interface SaveAttempt {
  scope: string
  explicit: boolean
  hasDatasets: boolean
  firstPath: string[]
  submitted: Json
}

const stageRouteFields = [
  'track_collection_id',
  'location_id',
  'start_stage',
  'end_stage',
  'start_point',
  'end_point',
  'status',
  'time_zone',
  'stop_stage',
  'stop_latitude',
  'stop_longitude',
] as const

interface EditorProps {
  resource: Resource
  recordId: string
  developer?: boolean
  onDirtyChange: (dirty: boolean) => void
}

async function readOngoingHike(signal: AbortSignal) {
  return record(await api('settings/mapshare/discovery', 'GET', undefined, signal)).ongoing === true
}

export function ResourceEditor({ resource, recordId, onDirtyChange, developer }: EditorProps) {
  const navigate = useAdminNavigate()
  const [importDirty, setImportDirty] = useState(false)
  const reportImportDirty = useCallback(
    (dirty: boolean) => {
      setImportDirty(dirty)
      onDirtyChange(dirty)
    },
    [onDirtyChange],
  )
  const id = recordId === 'new' ? '' : recordId
  const { name } = resource
  const lastWrite = useRef<Record<string, Json> | null>(null)
  const acknowledge = useCallback((snapshot: Record<string, Json>) => {
    lastWrite.current = snapshot
  }, [])
  const read = useCallback(
    async (signal: AbortSignal) => {
      const atStart = lastWrite.current
      const saved = record(
        await api(`${name}/${id}?locale=${EDITORIAL_SOURCE_LOCALE}`, 'GET', undefined, signal),
      )

      // A retry can overlap a write. Prefer the snapshot acknowledged since this read began.
      return atStart === lastWrite.current || !lastWrite.current ? saved : lastWrite.current
    },
    [name, id],
  )
  if (!id && resource.kind === 'hike') {
    return (
      <EditorCreation
        entity="hike"
        title={entityActionLabel('create', resource.kind)}
        dirty={importDirty}
      >
        <HikeImport
          onDirtyChange={reportImportDirty}
          onSaved={(nextId) => {
            onDirtyChange(false)
            navigate(adminHref(resource.name, nextId), { replace: true, persisted: true })
          }}
        />
      </EditorCreation>
    )
  }
  const props = { resource, id, onDirtyChange, acknowledge, developer, read }

  return id ? (
    <EditorRecord key={adminHref(name, id)} read={read}>
      {(data, refresh, refreshing) => (
        <Editor {...props} saved={data} refresh={refresh} refreshing={refreshing} />
      )}
    </EditorRecord>
  ) : (
    <Editor {...props} saved={null} />
  )
}

function Editor({
  resource,
  id,
  onDirtyChange,
  saved,
  refresh,
  acknowledge,
  read,
  developer,
  refreshing = false,
}: Omit<EditorProps, 'recordId'> & {
  saved: Json
  acknowledge: (snapshot: Record<string, Json>) => void
  read: (signal: AbortSignal) => Promise<Record<string, Json>>
  id: string
  refresh?: () => void
  refreshing?: boolean
}) {
  const navigate = useAdminNavigate()
  const searchParams = useSearchParams()
  const [source, setSource] = useState(() => record(saved))
  const [dependentSnapshot, setDependentSnapshot] = useState(source)
  const savedName = text(
    source.source_title ||
      source.name ||
      source.title ||
      record(source.translation).title ||
      record(source.content).title ||
      source.alt,
  )
  const hikeName = savedName.trim() || messages.field.untitled
  const needsDiscovery = resource.kind === 'hike' && source.status !== 'ongoing'
  const discovery = useEditorRead(needsDiscovery ? readOngoingHike : undefined)
  const loadReadiness = useCallback(
    async (signal: AbortSignal) =>
      savedTranslationBlockers(
        await api(`hikes/${id}/translation-readiness`, 'GET', undefined, signal),
      ),
    [id],
  )
  const readiness = useTranslationPoll(
    id && resource.kind === 'hike' ? loadReadiness : undefined,
    undefined,
    source.published === false,
  )
  useInitialAdminRead({
    pending: needsDiscovery && discovery.data === undefined && !discovery.error,
    error: discovery.error,
    retry: discovery.refresh,
  })
  const ongoingUnavailable = needsDiscovery && (discovery.data ?? true)
  const isLocation = resource.name === 'locations'
  const [locationDependencies, setLocationDependencies] = useState<{
    linked: boolean
  }>()
  const pageIdentity = resource.manualLocales
    ? pageLocaleIdentity(source.page_key, source.locale)
    : undefined
  const [published, setPublished] = useState(source.published !== false)
  const [publicationAttempted, setPublicationAttempted] = useState(false)
  const translationBlockers = useMemo(
    () => readiness.data ?? savedTranslationBlockers(source.translation_blockers),
    [readiness.data, source.translation_blockers],
  )
  const publicationTranslationIssue = useCallback(
    (owner: string, field: string, locale: string) => {
      const blocker = translationBlockers.find(
        (item) =>
          (item.owner_id ?? item.owner.id) === owner &&
          item.field_type === field &&
          item.locale === locale,
      )
      return blocker
        ? {
            invalid: publicationAttempted,
            message:
              blocker.reason === 'invalid_slug'
                ? translationMessages.invalidSlug
                : translationMessages.requiredMissing,
          }
        : undefined
    },
    [publicationAttempted, translationBlockers],
  )
  const schema = useMemo(() => editorSchema(resource), [resource])
  const scopes = useMemo(() => hikeFieldScopes(schema), [schema])
  const edits = useEditableRecord(() => (id ? writeValue(schema, saved) : initialValue(schema)))
  const { value, baseline: savedValue, edit: setValue } = edits
  const distanceEdit = edits.explicitPaths?.find((path) => path[0] === 'distance_km')
  const savedDistance = record(savedValue).distance_km
  const plannedDistance = record(record(source.automation).distance).source === 'planned'
  const sameManualDistance =
    Boolean(distanceEdit) &&
    typeof savedDistance === 'number' &&
    record(value).distance_km === savedDistance
  const automationEdits = useHikeAutomationEdits(id, source, savedValue, value, sameManualDistance)
  const savedLocation = record(source.location)
  const locationId = id && resource.kind === 'hike' ? text(record(value).location_id) : ''
  const readLocationKind = useCallback(
    async (signal: AbortSignal) => {
      const location = record(
        await api('locations/' + encodeURIComponent(locationId), 'GET', undefined, signal),
      )
      return { id: locationId, kind: location.kind }
    },
    [locationId],
  )
  const locationDetails = useEditorRead(
    locationId && locationId !== savedLocation.id ? readLocationKind : undefined,
  )

  let locationKind
  if (locationId === savedLocation.id) {
    locationKind = savedLocation.kind
  } else if (locationDetails.data?.id === locationId) {
    locationKind = locationDetails.data.kind
  }

  const trailLocation = locationKind === 'trail'
  const namedRouteDisabled = Boolean(locationId && (trailLocation || !locationKind))

  const entity = resourceIdentity(
    resource.name,
    isLocation && !id ? record(value).kind : source.kind,
  )
  const latestInput = useRef(value)
  useLayoutEffect(() => {
    latestInput.current = value
  }, [value])
  const { isLocked, setLocked, locked } = useEditorWriteLock()
  const [writingScope, setWritingScope] = useState('')
  const [pendingReads, setPendingReads] = useState<{
    command?: EntityCommand
    scope?: string
    snapshot: Record<string, Json>
    sections: ReadSection[]
    errors: string[]
  }>()
  const savingScope =
    writingScope || (pendingReads?.sections.length ? pendingReads.scope : '') || ''
  const [issues, setIssues] = useState<Record<string, FieldIssue[]>>({ publish: [], create: [] })
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [finishWarning, setFinishWarning] = useState('')
  const [translationDirty, setTranslationDirty] = useState<Record<string, number>>({})
  const targetSaves = useRef(new Map<string, CaptureTargetEdits>())
  const reportTranslationDirty = useCallback((field: string, dirty: boolean) => {
    setTranslationDirty((current) => {
      if (!dirty && !current[field]) {
        return current
      }
      const next = { ...current }
      if (dirty) {
        next[field] = (current[field] ?? 0) + 1
      } else {
        delete next[field]
      }

      return next
    })
  }, [])
  const registerTranslation = useCallback((field: string, action: CaptureTargetEdits | null) => {
    if (action) {
      targetSaves.current.set(field, action)
    } else {
      targetSaves.current.delete(field)
    }
  }, [])
  const datasets = useHikeDatasets(
    resource.kind === 'hike' ? id : undefined,
    text(source.publication_revision),
  )
  const importDirty = Boolean(datasets.key)
  const [templateDirty, setTemplateDirty] = useState(false)

  const owner = resource.kind === 'hike' && !published ? id : null
  const draftMode = !published && (resource.kind === 'hike' || isLocation || resource.manualLocales)

  const hikeSection = resource.kind === 'hike' ? initialHikeSection(savedValue, saved) : undefined
  const [galleryDirty, setGalleryDirty] = useState(false)
  const [achievementsDirty, setAchievementsDirty] = useState(false)
  const [overnightsDirty, setOvernightsDirty] = useState(false)
  const [stagesDirty, setStagesDirty] = useState(false)
  const polygon = usePolygonUpload(
    source,
    (polygon_filename, polygon_revision) => {
      setSource((previous) => ({ ...previous, polygon_filename, polygon_revision }))
    },
    refresh,
  )
  const image = useResourceImage({
    source,
    resource,
    id,
    owner,
    refresh,
    draftMode,
    isLocked,
    setLocked,
  })
  const dirty =
    !valuesEqual(value, savedValue) ||
    sameManualDistance ||
    image.dirty ||
    Boolean(polygon.edit) ||
    Object.keys(translationDirty).length > 0 ||
    galleryDirty ||
    achievementsDirty ||
    overnightsDirty ||
    stagesDirty ||
    Object.keys(automationEdits.pending).length > 0
  // Multiple related rows can save independently. Protect writes without labelling reads as edits.
  const [relatedWrites, setRelatedWrites] = useState(0)
  const trackRelatedWrite = useCallback((started: boolean) => {
    setRelatedWrites((count) => count + (started ? 1 : -1))
  }, [])
  const [missingTranslations, setMissingTranslations] = useState<
    Partial<Record<string, TranslationGap>>
  >({})
  const reportMissingTranslation = useCallback((field: string, missing?: TranslationGap) => {
    setMissingTranslations((current) => {
      return current[field] === missing ? current : { ...current, [field]: missing }
    })
  }, [])
  const refreshPublicationReadiness = readiness.refresh
  const refreshAfterTranslation = useCallback(() => {
    refresh?.()
    refreshPublicationReadiness()
  }, [refresh, refreshPublicationReadiness])
  const translationScope = useMemo(
    () => ({
      id,
      onDirty: reportTranslationDirty,
      onWrite: trackRelatedWrite,
      onSaved: refreshAfterTranslation,
      onMissing: reportMissingTranslation,
      publicationIssue: publicationTranslationIssue,
      register: registerTranslation,
    }),
    [
      id,
      reportTranslationDirty,
      trackRelatedWrite,
      refreshAfterTranslation,
      reportMissingTranslation,
      publicationTranslationIssue,
      registerTranslation,
    ],
  )
  const guardChanges =
    dirty ||
    importDirty ||
    templateDirty ||
    relatedWrites > 0 ||
    Boolean(savingScope) ||
    Boolean(automationEdits.previewing)
  const [command, setCommand] = useState<EntityCommand | ''>('')
  const [actionErrors, setActionErrors] = useState<string[]>([])
  const [actionNotice, setActionNotice] = useState('')
  const locationPublicationPending =
    isLocation &&
    (command === 'reviewPublication' || command === 'publish' || command === 'unpublish')
  const writing = Boolean(command || pendingReads?.sections.length)
  const busy =
    image.pending ||
    writing ||
    refreshing ||
    relatedWrites > 0 ||
    Boolean(automationEdits.previewing)
  const { status: hikeStatus, track_collection_id: hikeTemplate } = record(savedValue)
  function acceptHikeSnapshot(
    next: Record<string, Json>,
    acceptBaseline = edits.accept,
    refreshDependents = true,
  ) {
    acknowledge(next)
    setSource(next)
    if (refreshDependents) {
      setDependentSnapshot(next)
    }
    setPublished(next.published !== false)
    acceptBaseline(writeValue(schema, next))
  }
  async function readAfterBulkWands() {
    try {
      const canonical = await read(AbortSignal.timeout(30_000))
      // Each bulk response owns its complete section. Only the enclosing hike needs a readback.
      acceptHikeSnapshot(canonical, edits.accept, false)
    } catch {
      // The mutation was already acknowledged. Use the existing record retry for the read.
      refresh?.()
    }
  }
  function reconcileDependentReads(
    snapshot: Record<string, Json>,
    operation: { command: EntityCommand } | { scope: string },
  ) {
    setPendingReads({
      ...operation,
      snapshot,
      sections: snapshot.track_collection_id ? ['stages', 'stays'] : ['stays'],
      errors: [],
    })
  }
  function acknowledgeEntityWrite(next: Record<string, Json>, active: EntityCommand) {
    acceptHikeSnapshot(next)
    reconcileDependentReads(next, { command: active })
  }
  const actionReadSettled = useCallback(
    (section: ReadSection, snapshot: unknown, error?: string) => {
      setPendingReads((current) => {
        if (!current || current.snapshot !== snapshot || !current.sections.includes(section)) {
          return current
        }
        const sections = current.sections.filter((pending) => pending !== section)

        return { ...current, sections, errors: error ? [...current.errors, error] : current.errors }
      })
    },
    [],
  )
  // A new server snapshot updates the baseline without replacing mounted form controls.
  const [previousSnapshot, setPreviousSnapshot] = useState(saved)
  if (saved !== previousSnapshot) {
    setPreviousSnapshot(saved)
    if (!savingScope && !writing) {
      const next = record(saved)
      const baseline = writeValue(schema, next)
      setSource(next)
      setDependentSnapshot(next)
      edits.accept(baseline)
      setPublished(next.published !== false)
      image.acceptSnapshot(next)
    }
  }
  useEffect(() => {
    onDirtyChange(guardChanges || writing)
    return () => {
      onDirtyChange(false)
    }
  }, [guardChanges, writing, onDirtyChange])

  function report(scope: string, found: FieldIssue[]) {
    setIssues((previous) => ({ ...previous, [scope]: found }))
  }
  function showValidation(
    scope: string,
    found: FieldIssue[],
    explicit: boolean,
    form?: HTMLElement,
  ) {
    report(scope, found)
    if (explicit && found.length > 0) {
      revealIssues(found, form)
    }
  }
  function editorIssue(issue: FieldIssue): FieldIssue {
    const { path } = issue
    const parts = path.filter((part) => !['standard', 'about'].includes(part))
    // Pydantic includes the discriminated union tag between the array index and field.
    if (
      resource.kind === 'hike' &&
      parts[0] === 'cards' &&
      parts.length >= 4 &&
      parts[2] === fieldAt(value, ['cards', parts[1], 'type'])
    ) {
      return {
        path: [...parts.slice(0, 2), ...parts.slice(3)],
        message:
          parts.at(-1) === 'url' && issue.message === messages.validation.invalid
            ? messages.validation.httpUrl
            : issue.message,
      }
    }

    return { ...issue, path: parts }
  }

  function reportSaveFailure(error: unknown, attempt: SaveAttempt) {
    const { scope } = attempt
    const hasStatus = error instanceof Error && 'status' in error
    if (hasStatus && error instanceof ApiError && error.status === 412) {
      if (attempt.hasDatasets) {
        datasets.rejectStale()
      }
      refresh?.()
      setFailures((previous) => ({ ...previous, [scope]: messages.persistence.changed }))

      return
    }

    if (
      hasStatus &&
      error instanceof ApiError &&
      (error.status === 422 || (error.status === 409 && error.issues.length > 0))
    ) {
      const found =
        error.issues.length > 0
          ? error.issues.map((issue) => editorIssue(issue))
          : [{ path: attempt.firstPath, message: error.message }]

      // A late validation response only applies to fields that still hold the submitted value.
      const currentIssues = found.filter(({ path }) =>
        valuesEqual(fieldAt(latestInput.current, path), fieldAt(attempt.submitted, path)),
      )
      setFailures((previous) => ({
        ...previous,
        [scope]: currentIssues.length > 0 ? messages.persistence.invalid : '',
      }))
      showValidation(scope, currentIssues, attempt.explicit)

      return
    }

    if (error instanceof TypeError || (hasStatus && Number(error.status) >= 500)) {
      refresh?.()
    }
    setFailures((previous) => ({
      ...previous,
      [scope]: error instanceof Error ? error.message : messages.saveFailed,
    }))
  }

  async function save(
    scope: string,
    scoped: Change[],
    explicit: boolean,
    rawSnapshot = value,
    fields: Iterable<CaptureTargetEdits> = [],
    automationFields: string[] = [],
  ) {
    if (busy || isLocked()) {
      return
    }

    const targetEdits = captureSectionTranslations(fields)
    const hasDatasets = scope === 'supplementary' && importDirty
    const pendingWands = automationEdits.forFields(automationFields)
    const hasWands = Object.keys(pendingWands).length > 0
    if (id && scoped.length === 0 && !targetEdits.count && !hasDatasets && !hasWands) {
      edits.acceptEquivalent(changes(savedValue, rawSnapshot))
      report(scope, [])

      return savedValue
    }

    const submitted = id
      ? scoped.reduce((base, edit) => withField(base, edit.path, edit.value), savedValue)
      : prepareWrite(schema, rawSnapshot)

    setLocked(true)
    let submission: ReturnType<typeof edits.begin>
    try {
      const data = record(submitted)
      const baseline = record(savedValue)
      const confirmations =
        resource.kind === 'hike' ? await confirmHikeSave(baseline, data, explicit) : {}
      if (!confirmations) {
        return
      }
      const context = sectionContext(resource, baseline, published)
      if (hasDatasets && !(await datasets.confirm(scoped))) {
        return
      }

      const translationChanges = await targetEdits.prepare()
      submission = edits.begin(
        scoped.map((change) => ({ ...change, value: fieldAt(rawSnapshot, change.path) })),
      )
      if (!submission) {
        return
      }

      setWritingScope(scope)
      setPendingReads(undefined)
      setFailures((previous) => ({ ...previous, [scope]: '' }))
      const datasetEdits = hasDatasets ? await datasets.prepare(scoped) : undefined

      let response: Json
      if (id) {
        const patch = {
          changes: automationEdits.ignorePreviewFields(scoped, pendingWands),
          context,
          ...(hasWands ? { automation: automationEdits.command(pendingWands) } : {}),
          ...(datasetEdits ? { datasets: datasetEdits } : {}),
          ...confirmations,
          ...translationFields(translationChanges),
        }
        response = await patchWithTranslationConfirmation(
          `${resource.name}/${id}`,
          patch,
          (writing) => {
            setWritingScope(writing ? scope : '')
          },
        )
      } else {
        const { path, body } = creationRequest(resource, data, translationChanges)
        response = await api(path, 'POST', body)
      }

      const saved = record(response)
      targetEdits.accept(saved)
      if (!id) {
        onDirtyChange(false)
        navigate(adminHref(resource.name, text(saved.id)), { replace: true, persisted: true })

        return
      }

      if (datasetEdits) {
        datasets.accept(saved.dataset_outcomes)
      }
      if (saved.final_mapshare_error) {
        setFinishWarning(
          messages.field.finalMapshareFailed.replace('{reason}', text(saved.final_mapshare_error)),
        )
      }

      const persisted = writeValue(schema, saved)
      if (resource.kind === 'hike') {
        const metricsOnly = changesOnlyMetrics({
          changes: scoped,
          automationGroups: Object.keys(pendingWands),
          hasDatasets: Boolean(datasetEdits),
          hasTranslations: translationChanges.length > 0,
        })
        const persistence = submission
        acceptHikeSnapshot(
          saved,
          (snapshot) => {
            persistence.acknowledge(snapshot)
          },
          !metricsOnly,
        )
        automationEdits.acknowledge(pendingWands)
        if (
          datasetEdits ||
          confirmations.confirm_route_replacement ||
          confirmations.confirm_calendar_reset ||
          data.status !== baseline.status
        ) {
          reconcileDependentReads(saved, { scope })
        }
      } else {
        acknowledge(saved)
        setSource((previous) => ({ ...previous, ...saved }))
        setPublished(saved.published !== false)
        submission.acknowledge(persisted)
      }
      report(scope, [])

      return persisted
    } catch (error) {
      reportSaveFailure(error, {
        scope,
        explicit,
        hasDatasets,
        firstPath: scoped[0]?.path ?? [],
        submitted: rawSnapshot,
      })
    } finally {
      submission?.finish()
      setLocked(false)
      setWritingScope('')
    }
  }

  async function publish() {
    let confirmation
    if (pageIdentity) {
      confirmation = (
        published ? messages.entityEditor.unpublishLocale : messages.entityEditor.publishLocale
      )
        .replace('{language}', pageIdentity.language)
        .replace('{page}', pageIdentity.page)
        .replace('{pathname}', pageIdentity.pathname)
    } else if (resource.manualLocales) {
      if (published) {
        confirmation = messages.persistence.confirmUnpublish
      } else {
        confirmation = messages.persistence.confirmPublish
      }
    } else if (published) {
      confirmation = messages.entityActions.confirmUnpublish.replace('{entity}', resource.kind)
    } else {
      confirmation = messages.hikeWorkflow.confirmPublish
    }

    if (
      (!isLocation && !(await confirmAdmin(published ? 'unpublish' : 'publish', confirmation))) ||
      isLocked()
    ) {
      return
    }
    setLocked(true)
    const action = published ? 'unpublish' : 'publish'
    setCommand(isLocation ? 'reviewPublication' : action)
    report('publish', [])
    setPendingReads(undefined)
    setActionErrors([])
    setActionNotice('')
    try {
      if (resource.manualLocales) {
        const next = record(await api(`${resource.name}/${id}/publication`, 'POST', source))
        acknowledge(next)
        setSource(next)
        setPublished(next.published === true)
        edits.accept(writeValue(schema, next))
      } else if (isLocation) {
        const changes = await confirmLocationPublication(id, published)
        if (!changes) {
          return
        }
        setCommand(action)
        const next = record(await api(`locations/${id}/publication`, 'POST', changes))
        acknowledge(next)
        setSource(next)
        setPublished(next.published === true)
      } else {
        await api(
          `hike-imports/${id}/${published ? 'unpublish' : 'publish'}?expected=${encodeURIComponent(text(source.publication_revision))}`,
          'POST',
        )
        acknowledgeEntityWrite(await read(AbortSignal.timeout(30_000)), action)
      }
      setPublicationAttempted(false)
    } catch (error) {
      if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 422
      ) {
        const found = error.issues.map((issue) => editorIssue(issue))
        setActionErrors(entityActionErrors(error, messages.saveFailed))
        if (hikeEditor) {
          setPublicationAttempted(true)
          readiness.refresh()
          const actionable = found.filter((issue) => isHikePublicationField(issue.path, hikeStatus))
          if (actionable.length > 0) {
            report('publish', actionable)
            requestAnimationFrame(() => {
              revealIssues(actionable)
            })

            return
          }
          if (found.some((issue) => issue.path[0] === 'translation_blockers')) {
            const translated = found.flatMap((issue) => {
              if (issue.path[0] !== 'translation_blockers') {
                return []
              }
              const [owner, field] = issue.path[2]?.split('.') ?? []
              if (owner === 'location') {
                return [{ ...issue, path: ['location_id'] }]
              }

              return owner === 'hike' && field ? [{ ...issue, path: ['source', field] }] : []
            })
            requestAnimationFrame(() => {
              revealIssues(translated)
            })

            return
          }
        } else {
          if (found.length > 0) {
            showValidation('publish', found, true)
            return
          }
        }
      }
      if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 412
      ) {
        refresh?.()
        if (isLocation) {
          setActionNotice(messages.entityEditor.locationChanged)
          return
        }
        if (hikeEditor) {
          setActionNotice(messages.hikeWorkflow.publicationChanged)
          return
        }
      }
      if (
        (isLocation && error instanceof ApiError && error.status === 409) ||
        (hikeEditor && !(error instanceof ApiError))
      ) {
        refresh?.()
      }
      setActionErrors(entityActionErrors(error, messages.saveFailed))
    } finally {
      setLocked(false)
      setCommand('')
    }
  }

  async function recalculate() {
    if (
      guardChanges ||
      busy ||
      !(await confirmAdmin('resetCalendar', messages.hikeImport.resetCalendar)) ||
      isLocked()
    ) {
      return
    }
    setLocked(true)
    setCommand('recalculate')
    setPendingReads(undefined)
    setActionErrors([])
    setActionNotice('')
    try {
      acknowledgeEntityWrite(
        record(
          await api(
            `hikes/${id}/recalculate?expected=${encodeURIComponent(text(source.publication_revision))}`,
            'POST',
          ),
        ),
        'recalculate',
      )
      setActionNotice(messages.developer.recalculated)
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        refresh?.()
      }
      setActionErrors(entityActionErrors(error, messages.saveFailed))
    } finally {
      setLocked(false)
      setCommand('')
    }
  }

  async function remove() {
    const isHike = resource.kind === 'hike'
    const name = isHike
      ? hikeName
      : text(
          source.source_title ||
            source.name ||
            source.title ||
            record(source.content).title ||
            source.alt ||
            id,
        )

    let deletionMessage
    if (isHike) {
      deletionMessage = messages.deleteHikeDetail
    } else if (isLocation) {
      deletionMessage = messages.entityEditor.deleteLocation
    } else {
      deletionMessage = messages.permanentlyDeleteThisRecordRelatedContent
    }

    const confirmation = deletionMessage
      .replace('{kind}', resource.kind)
      .replace('{name}', () => name)
    const confirmed = isHike
      ? await confirmAdminWithText(
          'delete',
          confirmation,
          { expected: hikeName, label: messages.field.confirmHikeName, backLabel: messages.cancel },
          resource.kind,
        )
      : await confirmAdmin('delete', confirmation, resource.kind)
    if (!confirmed || isLocked()) {
      return
    }
    setLocked(true)
    setCommand('delete')
    setPendingReads(undefined)
    setActionErrors([])
    setActionNotice('')
    try {
      const path = `${resource.name}/${id}`
      if (resource.manualLocales) {
        await api(path, 'DELETE', source)
      } else {
        await api(path, 'DELETE')
      }
      onDirtyChange(false)
      navigate(adminHref(resource.name), { replace: true, persisted: true })
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        refresh?.()
        setActionErrors([messages.persistence.confirmAgain])

        return
      }
      setActionErrors(entityActionErrors(error, messages.deleteFailed))
    } finally {
      setLocked(false)
      setCommand('')
    }
  }
  useEffect(() => {
    function staleOwner() {
      refresh?.()
    }
    window.addEventListener('admin-draft-owner-changed', staleOwner)

    return () => {
      window.removeEventListener('admin-draft-owner-changed', staleOwner)
    }
  }, [refresh])
  const fieldIssues = useMemo(() => {
    const errors = Object.fromEntries(
      Object.values(issues)
        .flat()
        .map((issue) => [issue.path.join('.'), issue.message]),
    )
    if (!publicationAttempted || !locationId || errors.location_id) {
      return errors
    }
    const locationErrors = translationBlockers
      .filter(
        (blocker) => blocker.field_type.startsWith('location.') && blocker.owner.id === locationId,
      )
      .map((blocker) =>
        messages.hikeWorkflow.locationTranslationRequired
          .replace('{field}', blocker.field_label)
          .replace('{language}', messages.galleryLanguages[blocker.locale]),
      )
    if (locationErrors.length > 0) {
      errors.location_id = locationErrors.join(' ')
    }

    return errors
  }, [issues, locationId, publicationAttempted, translationBlockers])
  const hikeEditor = Boolean(id && resource.kind === 'hike')
  const changeValue = useCallback(
    (next: Json, shown?: Json, explicitPath?: string[]) => {
      const current = latestInput.current
      // A memoized section can retain an earlier view while a different section is edited.
      const working =
        shown !== undefined && shown !== current
          ? changes(shown, next).reduce(
              (value, change) => withField(value, change.path, change.value),
              current,
            )
          : next
      const changedPaths = changes(current, working)
      const touched = hikeEditor
        ? Object.entries(scopes)
            .filter(([, fields]) => changedPaths.some((edit) => ownsField(fields, edit.path)))
            .map(([id]) => id)
        : editorFieldSections(schema, working)
            .filter((section) =>
              changedPaths.some((edit) => section.group.fields.includes(edit.path[0])),
            )
            .map(({ id }) => id)
      setFailures((previous) =>
        touched.some((scope) => previous[scope])
          ? { ...previous, ...Object.fromEntries(touched.map((scope) => [scope, ''])) }
          : previous,
      )

      setIssues((previous) => {
        let updated = previous
        for (const [scope, items] of Object.entries(previous)) {
          const remaining = items.filter(
            (issue) =>
              !changedPaths.some(
                (change) =>
                  change.path.every((part, index) => issue.path[index] === part) ||
                  issue.path.every((part, index) => change.path[index] === part),
              ),
          )
          if (remaining.length !== items.length) {
            if (updated === previous) {
              updated = { ...previous }
            }
            updated[scope] = remaining
          }
        }

        return updated
      })
      latestInput.current = prepareDraft(schema, working)
      setValue(latestInput.current, explicitPath)
    },
    [hikeEditor, schema, scopes, setValue],
  )
  const changeHikeRelationship = useCallback(
    (field: 'location_id' | 'track_collection_id', next: Json) => {
      const current = record(latestInput.current)
      if (current[field] === next || (field === 'track_collection_id' && !next && hikeTemplate)) {
        return
      }
      changeValue({
        ...current,
        [field]: next,
        ...(field === 'track_collection_id'
          ? { route_direction: null, start_stage: null, end_stage: null }
          : {}),
      })
    },
    [changeValue, hikeTemplate],
  )
  function sectionWrite(fields: string[], input: Json) {
    const submission = sectionSubmission(schema, fields, savedValue, input)
    if (
      sameManualDistance &&
      fields.includes('distance_km') &&
      record(input).distance_km === savedDistance
    ) {
      // Sending the same figure explicitly tells the API to protect it as a manual distance.
      const edit = { path: ['distance_km'], before: savedDistance, value: savedDistance }

      return { ...submission, raw: [...submission.raw, edit], scoped: [...submission.scoped, edit] }
    }

    return submission
  }
  function renderSave(
    scope: string,
    title: string,
    fields: string[],
    children: ReactNode,
    supportingControls?: ReactNode,
  ) {
    const writable =
      hikeEditor && namedRouteDisabled
        ? fields.filter((field) => !hikePanelFields.namedRoute.includes(field))
        : fields
    const { raw, snapshot } = sectionWrite(writable, value)
    const fieldMatches = (field: string) =>
      ownsField(fields, ['source', field.split('.').at(-1) ?? ''])
    const targetSignature = Object.entries(translationDirty).filter(([key]) => fieldMatches(key))

    const incomplete = missingSectionInputs(schema, snapshot, writable, Boolean(draftMode)).map(
      (field) => ({
        path: field.split('.'),
        message:
          field === 'hiking_months' ? messages.selectHikingMonths : messages.persistence.required,
      }),
    )
    const overlap = edits.conflicts.filter((path) => ownsField(fields, path))
    const routeBlocked =
      stagesDirty && raw.some((change) => stageRouteFields.some((key) => key === change.path[0]))
    const datasetSignature = scope === 'supplementary' ? datasets.key : ''
    const wandSignature = Object.entries(automationEdits.forFields(writable)).map(
      ([name, preview]) => [name, preview.action],
    )
    const boundary =
      scope === 'geography' && polygon.edit && record(value).kind === 'area'
        ? polygon.signature
        : ''
    const hasChanges =
      boundary ||
      raw.length > 0 ||
      targetSignature.length > 0 ||
      datasetSignature ||
      wandSignature.length > 0
    const automatic = Boolean(
      scope !== 'supplementary' &&
      draftMode &&
      !raw.some((change) =>
        [
          'status',
          'hike_id',
          'tracking_start_at',
          'tracking_end_at',
          'time_zone',
          'track_collection_id',
          'start_stage',
          'end_stage',
          'route_direction',
        ].includes(change.path[0]),
      ),
    )

    let waitingReason
    if (hasChanges && incomplete.length > 0) {
      if (scope === 'cards') {
        waitingReason = messages.persistence.waitCardUrl
      } else {
        waitingReason = messages.persistence.waitSectionInput
      }
    }

    let saveFailure
    if (routeBlocked) {
      saveFailure = messages.persistence.stageGuard
    } else if (pendingReads?.scope === scope && pendingReads.errors.length > 0) {
      saveFailure = pendingReads.errors.join(' ')
    } else if (hasChanges) {
      saveFailure = failures[scope]
    }

    return (
      <SectionSave
        supportingControls={supportingControls}
        reportedIssues={issues[scope]}
        incomplete={incomplete}
        waiting={waitingReason}
        isLocked={isLocked}
        title={title}
        signature={
          hasChanges
            ? JSON.stringify([raw, targetSignature, datasetSignature, wandSignature, boundary])
            : ''
        }
        autosave={automatic}
        pending={savingScope === scope}
        operation={boundary && polygon.edit?.file ? messages.geometry.uploading : undefined}
        validationMessage={boundary && polygon.invalid ? messages.geometry.fixInvalid : undefined}
        busy={busy || Boolean(savingScope)}
        blocked={overlap.length > 0 || routeBlocked}
        retry={Boolean(boundary && polygon.failure)}
        failure={(boundary && polygon.failure) || saveFailure}
        save={async (explicit) => {
          const targets = [...targetSaves.current].flatMap(([field, capture]) =>
            fieldMatches(field) ? [capture] : [],
          )
          const { scoped, snapshot } = sectionWrite(writable, latestInput.current)
          const persisted = await save(scope, scoped, explicit, snapshot, targets, writable)
          if (persisted && boundary) {
            setLocked(true)
            setWritingScope(scope)
            try {
              await polygon.save(id, Boolean(draftMode), explicit)
            } finally {
              setWritingScope('')
              setLocked(false)
            }
          }
        }}
        report={(found) => {
          report(scope, found)
        }}
        conflicts={<FieldConflicts state={edits} paths={overlap} resolve={edits.resolve} />}
      >
        {children}
      </SectionSave>
    )
  }
  function renderForm(fieldSections: ReturnType<typeof editorFieldSections>) {
    const context = {
      draftStorage: Boolean(draftMode || (!id && resource.manualLocales)),
      durationDays: source.duration_days,
      schema: schema.title || '',
      value,
      ongoingUnavailable,
    }
    const sections = isLocation
      ? fieldSections.map((section) =>
          section.id === 'sourceContent'
            ? { ...section, fields: section.fields.filter((key) => key !== 'tag_ids') }
            : section,
        )
      : fieldSections

    let fieldCaptions
    if (resource.manualLocales) {
      fieldCaptions = messages.entityEditor.pageCaptions
    } else if (isLocation) {
      fieldCaptions = messages.entityEditor.locationCaptions
    }

    function locationFields(sectionId: string) {
      if (!isLocation) {
        return
      }
      if (sectionId === 'geography' && id && record(value).kind === 'area') {
        return {
          polygon: (
            <PolygonUpload
              polygon={polygon}
              disabled={busy || Boolean(savingScope)}
              pending={savingScope === 'geography'}
            />
          ),
        }
      }
      if (sectionId === 'sourceContent') {
        return {
          tag_ids: (
            <Fields
              schema={schema.properties?.tag_ids ?? {}}
              path="tag_ids"
              label="tag_ids"
              issues={fieldIssues}
              context={context}
              value={record(value).tag_ids}
              baseline={id ? record(savedValue).tag_ids : undefined}
              onChange={(next) => {
                changeValue(withField(value, ['tag_ids'], next))
              }}
            />
          ),
        }
      }
    }

    const formFields = (
      <Fields
        schema={schema}
        issues={fieldIssues}
        readinessHint={isLocation ? messages.entityEditor.storageRequired : undefined}
        sectionLayout={(sectionId) =>
          editorPanelLayout({
            resource: resource.name,
            sectionId,
            entity,
            value,
            baseline: id ? savedValue : undefined,
            additionalFields: locationFields(sectionId),
          })
        }
        captions={fieldCaptions}
        sectionForm={
          id
            ? (section, children) => {
                const scope = section.id
                return renderSave(scope, section.title, section.group.fields, children)
              }
            : undefined
        }
        pendingSection={polygon.edit ? 'geography' : undefined}
        sections={sections}
        references={referencesFor(resource, value, id)}
        value={value}
        context={context}
        baseline={savedValue}
        label={resource.label}
        onChange={(next) => {
          if (isLocation && record(next).kind !== record(value).kind) {
            polygon.cancel()
          }
          changeValue(next)
        }}
      />
    )
    if (id) {
      return formFields
    }

    return (
      <Stack
        component="form"
        noValidate
        onKeyDown={saveFormShortcut}
        onSubmit={(event) => {
          event.preventDefault()
          const found = invalidFields(event.currentTarget)
          showValidation('create', found, true, event.currentTarget)
          if (found.length > 0) {
            return
          }
          void save('create', [], true, latestInput.current, targetSaves.current.values())
        }}
      >
        <EditorFieldset disabled={Boolean(savingScope)}>{formFields}</EditorFieldset>
        <PersistenceControls
          automatic={false}
          persisted={false}
          signature={dirty ? JSON.stringify(value) : ''}
          pending={Boolean(savingScope)}
          invalid={issues.create.length > 0}
          action={entityActionLabel('create', resource.kind)}
          mobileAction={entityActionLabel('create', resource.kind)}
          failure={failures.create}
          onSave={() => undefined}
          submit
        />
      </Stack>
    )
  }

  function specialist(sectionId: string) {
    if (sectionId === 'supplementary') {
      let supplementaryProgress: SectionInfo['progress']
      if (datasets.hasDatasets || fieldScopeHasData(schema, value, scopes.supplementary)) {
        supplementaryProgress = 'ready'
      } else if (datasets.saved.data) {
        supplementaryProgress = 'optional'
      } else {
        supplementaryProgress = 'unknown'
      }

      return (
        <EditorSection
          sectionId="supplementary"
          title={messages.hikeEditor.sections.tracking}
          progress={supplementaryProgress}
          nestedDirty={scopeDirty('supplementary') || importDirty}
          summary={
            datasets.saved.data
              ? datasets.originalRoles
                  .map((role) => messages.hikeEditor.recordingsSummary[role])
                  .join(' · ') || messages.hikeEditor.noRouteFiles
              : undefined
          }
        >
          {hikeForm(
            'supplementary',
            messages.hikeEditor.sections.tracking,
            <HikeDatasets
              datasets={datasets}
              disabled={busy || Boolean(savingScope)}
              ongoing={source.status === 'ongoing'}
              issues={issues.supplementary}
            />,
          )}
        </EditorSection>
      )
    }
    if (!id) {
      return null
    }
    switch (sectionId) {
      case 'overnight-stays':
        return (
          <HikeAutomation.Provider
            value={{
              groups: record(source.automation),
              timeZone: text(source.time_zone) || undefined,
              blocked: busy || guardChanges,
              onAction: changeAutomation,
            }}
          >
            <StableOvernights
              hikeId={id}
              unavailable={source.overnights_applicable === false}
              hikeZone={text(source.time_zone) || null}
              snapshot={dependentSnapshot}
              onSnapshotSettled={actionReadSettled}
              revision={text(source.publication_revision)}
              onSaved={refresh}
              onBulkSaved={readAfterBulkWands}
              onWriteChange={trackRelatedWrite}
              onDirtyChange={setOvernightsDirty}
            />
          </HikeAutomation.Provider>
        )
      case 'stage-completion':
        return hikeTemplate || stagesDirty ? (
          <StableStageCompletions
            snapshot={dependentSnapshot}
            onSnapshotSettled={actionReadSettled}
            onSaved={refresh}
            onBulkSaved={readAfterBulkWands}
            blocked={busy || guardChanges}
            hikeZone={text(source.time_zone) || null}
            path={`${resource.name}/${id}/stages`}
            onWriteChange={trackRelatedWrite}
            onDirtyChange={setStagesDirty}
          />
        ) : (
          <EditorSection
            sectionId="stage-completion"
            title={messages.stageCompletions.title}
            disabled
            progress="unavailable"
            summary={messages.editor.templateFirst}
          />
        )
      case 'gallery':
        return (
          <DraftOwner.Provider value={isLocation && draftMode ? id : owner}>
            <StableGallery
              location={isLocation}
              savedCover={text(source.cover_photo_id) || null}
              onCoverSaved={refresh}
              hikeId={id}
              sourceMissing={sourceGapSections.has('gallery')}
              onDirtyChange={setGalleryDirty}
              onWriteChange={trackRelatedWrite}
            />
          </DraftOwner.Provider>
        )
      case 'achievements':
        return (
          <StableAchievements
            hikeId={id}
            sourceMissing={sourceGapSections.has('achievements')}
            onDirtyChange={setAchievementsDirty}
            onWriteChange={trackRelatedWrite}
          />
        )
      case 'image':
        if (!resource.image) {
          return null
        }
        return (
          <EditorSection
            sectionId="image"
            nestedDirty={image.dirty}
            title={messages.image}
            progress={image.hasImage ? 'ready' : 'optional'}
          >
            <ResourceImage image={image} entity={entity} busy={busy} savingScope={savingScope} />
          </EditorSection>
        )
      case 'publish':
        return (
          <EntityAction
            variant="contained"
            aria-disabled={locationPublicationPending || undefined}
            disabled={
              (busy && !locationPublicationPending) ||
              guardChanges ||
              Boolean(publicationRestriction) ||
              (isLocation && published && !locationDependencies)
            }
            onClick={() => void publish()}
          >
            {isLocation && actionWasPublished
              ? messages.entityEditor.locationDraft
              : entityActionLabel(actionWasPublished ? 'unpublish' : 'publish', resource.kind)}
          </EntityAction>
        )
      case 'danger':
        return (
          <EntityAction
            id="danger"
            variant="outlined"
            color="error"
            disabled={
              busy || Boolean(savingScope) || (isLocation && locationDependencies?.linked !== false)
            }
            onClick={() => void remove()}
          >
            {entityActionLabel('delete', resource.kind)}
          </EntityAction>
        )
      default:
        return null
    }
  }
  const groups = editorFieldSections(schema, value, missingTranslations)
  function scopeDirty(scope: HikeFieldScope) {
    return scopes[scope].some(
      (field) =>
        automationEdits.dirtyFields.has(field) ||
        !valuesEqual(fieldAt(value, field.split('.')), fieldAt(savedValue, field.split('.'))),
    )
  }
  const missingFields = [
    ...groups.flatMap((group) => group.missingFields ?? []),
    ...(hikeEditor ? incompleteHikeCoordinates(record(value)) : []),
    ...(Array.isArray(source.publication_blockers)
      ? source.publication_blockers
          .map((item) => record(item).loc)
          .filter((path) => Array.isArray(path))
          .map((path) => path.map((part) => text(part)).join('.'))
      : []),
    ...(translationBlockers.some(
      (item) =>
        item.locale === EDITORIAL_SOURCE_LOCALE &&
        item.field_type.startsWith('location.') &&
        item.owner.id === locationId,
    )
      ? ['location_id']
      : []),
  ]
  async function changeAutomation(group: string, action: WandAction) {
    if (!id || isLocked() || guardChanges) {
      return
    }
    setLocked(true)
    setWritingScope('automation')
    try {
      const updated = record(
        await api(`hikes/${id}/automation/${group}`, 'PUT', {
          ...action,
          expected: source.publication_revision ?? null,
        }),
      )
      acceptHikeSnapshot(updated)
    } finally {
      setLocked(false)
      setWritingScope('')
    }
  }
  function editHikeFields(next: Json, shown: Json, field?: string) {
    const editsDistance = field === 'distance_km'
    const explicitPath = editsDistance && plannedDistance ? [field] : undefined
    if (explicitPath) {
      setFailures((previous) => (previous.route ? { ...previous, route: '' } : previous))
    }
    const touched = changes(shown, next)
    if (editsDistance && !touched.some(({ path }) => path[0] === field)) {
      touched.push({
        path: [field],
        before: fieldAt(shown, [field]),
        value: fieldAt(next, [field]),
      })
    }
    const overridden = Object.fromEntries(
      touched.flatMap(({ path }) => {
        const group = automationForField(automationEdits.groups, path.join('.'))?.[0]
        return group && Object.hasOwn(automationEdits.pending, group)
          ? [[group, automationEdits.pending[group]]]
          : []
      }),
    )
    let updated = latestInput.current
    for (const preview of Object.values(overridden)) {
      for (const [field, value] of Object.entries(preview.fields)) {
        updated = withField(updated, [field], value)
      }
    }
    automationEdits.acknowledge(overridden)
    changeValue(
      touched.reduce((working, edit) => withField(working, edit.path, edit.value), updated),
      undefined,
      explicitPath,
    )
  }
  function hikeFields(scope: HikeFieldScope) {
    return (
      <HikeAutomation.Provider
        value={{
          groups: automationEdits.groups,
          dirtyFields: automationEdits.dirtyFields,
          timeZone: text(source.time_zone) || undefined,
          blocked: busy || Boolean(savingScope) || locked,
          onAction: async (group, action) => {
            if (!isLocked()) {
              setFailures((previous) => ({ ...previous, [scope]: '' }))
              await automationEdits.stage(group, action, automationEdits.forFields(scopes[scope]))
              if (group === 'distance' && distanceEdit) {
                edits.forgetExplicit(distanceEdit)
              }
            }
          },
        }}
      >
        <HikeFields
          scope={scope}
          paths={scopes[scope]}
          resource={resource}
          recordId={id}
          schema={schema}
          value={automationEdits.displayed}
          baseline={savedValue}
          editorContext={{
            draftStorage: draftMode,
            readinessFields: missingFields.filter((path) =>
              ownsField(scopes[scope], path.split('.')),
            ),
            ongoingUnavailable,
            durationDays: source.duration_days,
            savedStatus: source.status,
            initialStatus: source.initial_status,
            published,
            durationMinutes: source.duration_minutes,
          }}
          issues={fieldIssues}
          namedRouteDisabled={namedRouteDisabled}
          trailLocation={trailLocation}
          onChange={editHikeFields}
          onRelationshipChange={changeHikeRelationship}
        />
      </HikeAutomation.Provider>
    )
  }
  function hikeForm(scope: HikeFieldScope, title: string, supportingControls?: ReactNode) {
    return renderSave(
      scope,
      title,
      scopes[scope],
      scope === 'supplementary' ? (
        <PanelStack>
          {hikeFields(scope)}
          {supportingControls}
        </PanelStack>
      ) : (
        hikeFields(scope)
      ),
      scope === 'route' && id ? (
        <HikeTemplateUpload
          id={id}
          source={source}
          onSaved={refresh}
          onWriteChange={trackRelatedWrite}
          onDirtyChange={setTemplateDirty}
          disabled={dirty || busy || relatedWrites > 0 || Boolean(savingScope)}
        />
      ) : undefined,
    )
  }
  const sourceGapSections = new Set([
    ...translationBlockers.flatMap((item) =>
      item.locale === EDITORIAL_SOURCE_LOCALE
        ? [hikeTranslationBlockerSection(item.field_type)]
        : [],
    ),
    ...Object.entries(missingTranslations).flatMap(([field, missing]) =>
      missing === 'source' ? [hikeTranslationBlockerSection(field)] : [],
    ),
  ])
  const targetGapSections = new Set([
    ...translationBlockers.flatMap((item) =>
      item.locale !== EDITORIAL_SOURCE_LOCALE
        ? [hikeTranslationBlockerSection(item.field_type)]
        : [],
    ),
    ...Object.entries(missingTranslations).flatMap(([field, missing]) =>
      missing === 'target' ? [hikeTranslationBlockerSection(field)] : [],
    ),
  ])
  const workspace = hikeWorkspaceSections.map<SectionInfo>(([sectionId, title]) => {
    const owned = Object.hasOwn(scopes, sectionId) ? scopes[sectionId as HikeFieldScope] : []
    const required = sectionId === 'journey' || sectionId === 'route'
    const missing =
      sourceGapSections.has(sectionId) ||
      missingFields.some((path) => ownsField(owned, path.split('.')))

    let progress
    if (missing) {
      progress = 'missing' as const
    } else if (required || fieldScopeHasData(schema, value, owned)) {
      progress = 'ready' as const
    } else {
      progress = 'optional' as const
    }

    return {
      id: sectionId,
      title,
      required,
      progress: owned.length === 0 && !missing ? 'unknown' : progress,
      translationsMissing: targetGapSections.has(sectionId),
      summary:
        sectionId === 'cards' ? groups.find((group) => group.id === sectionId)?.summary : undefined,
    }
  })
  const publication = isLocation || hikeEditor || resource.manualLocales ? { published } : undefined

  let publicationRestriction: string | undefined
  if (hikeEditor && published && hikeStatus === 'ongoing') {
    publicationRestriction = messages.hikeImport.unpublishOngoing
  }

  const activeCommand =
    command || (pendingReads?.sections.length ? pendingReads.command : undefined)
  const actionWasPublished =
    activeCommand === 'unpublish' || (activeCommand !== 'publish' && published)
  const entityProgress =
    activeCommand &&
    {
      reviewPublication: messages.loading,
      publish: messages.persistence.publishing,
      unpublish: messages.persistence.unpublishing,
      delete: messages.persistence.deleting,
      recalculate: messages.developer.recalculating,
    }[activeCommand]
  const workspaceHeader = (
    <EntityHeader
      entity={entity}
      name={hikeEditor ? hikeName : savedName || resource.label}
      breadcrumbName={savedName}
      actionsLabel={hikeEditor ? messages.hikeEditor.actions : undefined}
      publication={publication}
      dirty={dirty || importDirty || templateDirty}
      metadata={
        hikeEditor ? (
          <LifecycleStatus status={source.status} />
        ) : pageIdentity ? (
          <PageLocaleIdentity identity={pageIdentity} />
        ) : undefined
      }
      actions={
        <>
          {(hikeEditor || isLocation || resource.manualLocales) && specialist('publish')}
          {hikeEditor && developer && (
            <EntityAction
              developer
              variant="outlined"
              disabled={busy || guardChanges}
              onClick={() => void recalculate()}
            >
              {messages.developer.recalculate}
            </EntityAction>
          )}
          {specialist('danger')}
        </>
      }
      actionProgress={entityProgress || undefined}
      actionErrors={[
        ...(isLocation &&
        !published &&
        Array.isArray(source.publication_gaps) &&
        actionErrors.length === 0
          ? source.publication_gaps.map((gap) => text(gap))
          : []),
        ...(hikeEditor && issues.publish.length > 0 ? [messages.hikeWorkflow.notPublishable] : []),
        ...actionErrors,
        ...(pendingReads?.command ? pendingReads.errors : []),
      ]}
      actionInformation={[
        publicationRestriction,
        isLocation && locationDependencies?.linked && messages.entityEditor.locationDependencies,
        guardChanges && !busy && messages.persistence.saveFirst,
        !writing && !pendingReads?.errors.length && actionNotice,
      ]}
      relationships={
        !resource.manualLocales && (
          <>
            <StableRelationships
              resource={resource.name}
              saved={hikeEditor ? dependentSnapshot : source}
              onLocationDependencies={isLocation ? setLocationDependencies : undefined}
            />
            {finishWarning && <Alert severity="warning">{finishWarning}</Alert>}
            {Array.isArray(source.automation_conflicts) &&
              source.automation_conflicts.length > 0 && (
                <Alert severity="warning">
                  {messages.hikeEditor.automationConflict}
                  <ul>
                    {source.automation_conflicts.map((item, index) => (
                      <li key={index}>{text(record(item).msg)}</li>
                    ))}
                  </ul>
                </Alert>
              )}
          </>
        )
      }
    />
  )

  const hikeContext = hikeEditor ? editorDirectoryContext('hikes', searchParams) : undefined
  const locationContext =
    isLocation && id ? editorDirectoryContext('locations', searchParams) : undefined
  const requestedHikeSection = hikeContext?.section
  const requestedLocationSection = locationContext?.section
  const structure = hikeEditor ? workspace : editorStructure(resource, groups)
  const defaultSection = groups[0]?.id
  const locationSectionFallback = requestedLocationSection ? defaultSection : undefined
  let initialSection
  if (hikeEditor) {
    initialSection = (hikeSection && hikeSectionAliases[hikeSection]) || hikeSection || 'journey'
    if (requestedHikeSection) {
      initialSection = workspace.some(({ id }) => id === requestedHikeSection)
        ? requestedHikeSection
        : 'journey'
    }
  } else if (resource.manualLocales) {
    initialSection = 'publication'
  } else {
    initialSection = structure.some(
      ({ id, disabled }) => id === requestedLocationSection && !disabled,
    )
      ? requestedLocationSection
      : defaultSection
  }

  const editor = (
    <EditorSections
      linked
      sequentialNavigation
      disableUnavailableLinks={hikeEditor}
      indicateDirty
      initialSection={initialSection}
      unavailableInitialSectionFallback={requestedHikeSection ? 'journey' : locationSectionFallback}
      aliases={hikeEditor ? hikeSectionAliases : undefined}
      structure={structure}
    >
      {(sections) => (
        <>
          {workspaceHeader}
          {needsDiscovery && discovery.error && (
            <ReadError message={discovery.error} retry={discovery.refresh} />
          )}
          {hikeContext && (
            <>
              <HikeNavigation id={id} options={hikeContext.options} />
              {workspace.map(({ id: sectionId, title }) => {
                if (sectionId === 'supplementary' || !Object.hasOwn(scopes, sectionId)) {
                  return <Fragment key={sectionId}>{specialist(sectionId)}</Fragment>
                }
                const scope = sectionId as HikeFieldScope

                return (
                  <EditorSection
                    key={scope}
                    automationEnabled={sectionAutomationEnabled(
                      automationEdits.groups,
                      scopes[scope],
                    )}
                    sectionId={scope}
                    title={title}
                    validationError={issues.publish.some((issue) =>
                      ownsField(scopes[scope], issue.path),
                    )}
                    nestedDirty={scopeDirty(scope) || undefined}
                  >
                    {hikeForm(scope, title)}
                  </EditorSection>
                )
              })}
            </>
          )}
          {!hikeEditor && (
            <>
              {locationContext && <LocationNavigation id={id} options={locationContext.options} />}
              {renderForm(sections.filter(isFieldSection))}
              {sections
                .filter((section) => !isFieldSection(section))
                .map(({ id: sectionId }) => (
                  <Fragment key={sectionId}>{specialist(sectionId)}</Fragment>
                ))}
            </>
          )}
        </>
      )}
    </EditorSections>
  )

  return (
    <DraftOwner.Provider value={owner}>
      <ManagedTranslationScope.Provider value={translationScope}>
        {id ? (
          <EditorWorkspace
            entity={entity}
            backgroundWritePending={Boolean(
              draftMode && (relatedWrites > 0 || savingScope || image.pending),
            )}
          >
            {editor}
          </EditorWorkspace>
        ) : (
          <EditorCreation
            entity={entity}
            title={entityActionLabel('create', resource.kind)}
            dirty={dirty}
          >
            <EditorSections linked numbered initialSection={groups[0]?.id}>
              {renderForm(groups)}
            </EditorSections>
          </EditorCreation>
        )}
      </ManagedTranslationScope.Provider>
    </DraftOwner.Provider>
  )
}
