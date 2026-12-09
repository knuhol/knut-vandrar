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
import { Alert, Button, Stack } from '@mui/material'
import { useAdminNavigate } from './useAdminNavigate'
import { EditorFieldset } from './EditorFieldset'
import { EditorActionRow, EntityAction } from './EditorActions'
import { editorPanelLayout } from './EntityEditorPanels'
import { PageLocaleIdentity } from './PageLocaleIdentity'
import { UploadButton } from './UploadButton'

import { Panel, PanelStack } from './EditorPanels'
import { EditorWorkspace } from './EditorWorkspace'
import { PendingUploadRow } from './PendingUploadRow'
import { PendingImageOperation } from './PendingImageOperation'
import { HikeAutomation } from './HikeAutomationIndicator'
import { HikeFields } from './HikeWorkspace/HikeFields'

import { DraftOwner, draftPath, PersistenceControls } from './PersistenceControls'
import { EditorCreation } from './EditorCreation'
import { EditorRecord } from './EditorRecord'
import { useEditorRead } from './useEditorRead'
import { useTranslationPoll } from './useTranslationPoll'
import { useInitialAdminRead } from './AdminPage'
import { ReadError } from './ReadError'
import { EditorRelationships } from './EditorRelationships'
import { EntityHeader } from './EntityHeader'
import { HikeImport, HikeTemplateUpload } from './HikeImport'
import { HikeDatasets, useHikeDatasets } from './HikeDatasets'
import { OvernightStaysEditor } from './OvernightStaysEditor'
import { StageCompletionsEditor } from './StageCompletionsEditor'
import { GalleryEditor } from './GalleryEditor'
import { AchievementsEditor } from './AchievementsEditor'
import { ImagePreview } from './ImagePreview'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { Fields } from './Fields'
import { ManagedTranslationScope } from './ManagedTranslationField'
import { FieldConflicts } from './FieldConflicts'
import { SectionSave, invalidFields, revealIssues, type FieldIssue } from './SectionSave'
import { useEditableRecord } from './useEditableRecord'
import { useHikeAutomationEdits } from './useHikeAutomationEdits'
import { LifecycleStatus } from './LifecycleStatus'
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
import { api, ApiError, imageValidationError } from '@/admin/client'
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
type EntityCommand = 'publish' | 'unpublish' | 'delete' | 'recalculate'
type ReadSection = 'stages' | 'stays'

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
      const saved = record(await api(`${name}/${id}?locale=en`, 'GET', undefined, signal))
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
  const [source, setSource] = useState(() => record(saved))
  const [dependentSnapshot, setDependentSnapshot] = useState(source)
  const savedName = text(
    source.english_title ||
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
    publishedHikes: boolean
  }>()
  const pageIdentity = resource.manualLocales
    ? pageLocaleIdentity(source.page_key, source.locale)
    : undefined
  const [published, setPublished] = useState(source.published !== false)
  const locationUnpublishBlocked = isLocation && published && locationDependencies?.publishedHikes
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
  const automationEdits = useHikeAutomationEdits(id, source, savedValue, value)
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
  const locationKind =
    locationId === savedLocation.id
      ? savedLocation.kind
      : locationDetails.data?.id === locationId
        ? locationDetails.data.kind
        : undefined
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
  const lock = useRef(false)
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

  const [imageEdit, setImageEdit] = useState<{
    error?: string
    file: File | null
    key: string
    expected: string
    removalApproved: boolean
  } | null>(null)
  const [imagePending, setImagePending] = useState(false)
  const imageError =
    imageEdit?.error ||
    (resource.image && imageEdit?.file && imageEdit.file.size > resource.imageMaxBytes
      ? messages[resource.imageLimitMessage]
      : undefined)
  const [imageFailure, setImageFailure] = useState('')
  const [imageConflict, setImageConflict] = useState<string>()
  const [imageRevision, setImageRevision] = useState(text(source.image_revision) || 'none')
  const owner = resource.kind === 'hike' && !published ? id : null
  const draftMode = !published && (resource.kind === 'hike' || isLocation || resource.manualLocales)

  const hikeSection = resource.kind === 'hike' ? initialHikeSection(savedValue, saved) : undefined
  const [galleryDirty, setGalleryDirty] = useState(false)
  const [achievementsDirty, setAchievementsDirty] = useState(false)
  const [overnightsDirty, setOvernightsDirty] = useState(false)
  const [stagesDirty, setStagesDirty] = useState(false)
  const dirty =
    !valuesEqual(value, savedValue) ||
    Boolean(imageEdit) ||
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
  const [imageVersion, setImageVersion] = useState(Date.now)
  const [hasImage, setHasImage] = useState(Boolean(source.logo_url))
  const [failedImagePreview, setFailedImagePreview] = useState<number>()
  const [command, setCommand] = useState<EntityCommand | ''>('')
  const [actionErrors, setActionErrors] = useState<string[]>([])
  const [actionNotice, setActionNotice] = useState('')
  const writing = Boolean(command || pendingReads?.sections.length)
  const busy =
    imagePending ||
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
      const nextRevision = text(next.image_revision) || 'none'
      if (nextRevision !== imageRevision) {
        setImageVersion(Date.now())
      }
      setImageRevision(nextRevision)
      edits.accept(baseline)
      setPublished(next.published !== false)
      setHasImage(Boolean(next.logo_url))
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
  async function save(
    scope: string,
    scoped: Change[],
    explicit: boolean,
    rawSnapshot = value,
    fields: Iterable<CaptureTargetEdits> = [],
    automationFields: string[] = [],
  ) {
    if (busy || lock.current) {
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
    lock.current = true
    let submission: ReturnType<typeof edits.begin>
    try {
      const data = record(submitted)
      if (
        resource.kind === 'hike' &&
        record(savedValue).status !== 'ongoing' &&
        data.status === 'ongoing' &&
        (!explicit || !(await confirmAdmin('startHike', messages.garmin.startConfirmation)))
      ) {
        return
      }
      const baseline = record(savedValue)
      let confirmRouteReplacement = false
      let confirmCalendarReset = false
      if (resource.kind === 'hike') {
        if (
          baseline.status === 'ongoing' &&
          (data.status === 'completed' || data.status === 'aborted') &&
          !(await confirmAdmin(
            data.status === 'aborted' ? 'cancelFieldHike' : 'complete',
            messages.hikeImport.finishConfirmation,
          ))
        ) {
          return
        }
        if (
          baseline.track_collection_id &&
          baseline.track_collection_id !== data.track_collection_id
        ) {
          if (
            !explicit ||
            !(await confirmAdmin('changeRouteTemplate', messages.hikeImport.replaceTemplate))
          ) {
            return
          }
          confirmRouteReplacement = true
        }
        const previousEnd = Date.parse(text(baseline.tracking_end_at))
        const nextEnd = Date.parse(text(data.tracking_end_at))
        if (
          baseline.time_zone !== data.time_zone ||
          baseline.tracking_start_at !== data.tracking_start_at ||
          (Number.isFinite(nextEnd) && (!Number.isFinite(previousEnd) || nextEnd < previousEnd))
        ) {
          if (
            !explicit ||
            !(await confirmAdmin('resetCalendar', messages.hikeImport.resetCalendar))
          ) {
            return
          }
          confirmCalendarReset = true
        }
      }
      const context: Record<string, Json> = {}
      if (resource.kind === 'hike' || isLocation || resource.manualLocales) {
        context.published = published
      }
      if (resource.manualLocales) {
        context.page_key = record(savedValue).page_key
        context.locale = record(savedValue).locale
      }
      if (resource.kind === 'hike') {
        context.status = hikeStatus
      }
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
      const saved = record(
        id
          ? await patchWithTranslationConfirmation(
              `${resource.name}/${id}`,
              {
                changes: automationEdits.ignorePreviewFields(scoped, pendingWands),
                context,
                ...(hasWands ? { automation: automationEdits.command(pendingWands) } : {}),
                ...(datasetEdits ? { datasets: datasetEdits } : {}),
                ...(confirmRouteReplacement ? { confirm_route_replacement: true } : {}),
                ...(confirmCalendarReset ? { confirm_calendar_reset: true } : {}),
                ...(translationChanges.length > 0
                  ? { translation_changes: translationChanges }
                  : {}),
              },
              (writing) => {
                setWritingScope(writing ? scope : '')
              },
            )
          : await api(
              resource.name + (resource.manualLocales ? '/drafts' : ''),
              'POST',
              resource.manualLocales
                ? {
                    ...record(submitted),
                    published: false,
                    content: Object.fromEntries(
                      Object.entries(record(record(submitted).content)).filter(
                        ([, entry]) => entry !== null,
                      ),
                    ),
                  }
                : {
                    ...record(submitted),
                    ...(translationChanges.length > 0
                      ? { translation_changes: translationChanges }
                      : {}),
                  },
            ),
      )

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
        const metricsOnly =
          !datasetEdits &&
          translationChanges.length === 0 &&
          scoped.every(({ path: [field] }) => field === 'distance_km' || field === 'ascent_m') &&
          Object.keys(pendingWands).every((group) => group === 'distance' || group === 'ascent')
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
          confirmRouteReplacement ||
          confirmCalendarReset ||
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
      if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 412
      ) {
        if (hasDatasets) {
          datasets.rejectStale()
        }
        refresh?.()
        setFailures((previous) => ({ ...previous, [scope]: messages.persistence.changed }))
      } else if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        (error.status === 422 || (error.status === 409 && error.issues.length > 0))
      ) {
        const found =
          error.issues.length > 0
            ? error.issues.map((issue) => editorIssue(issue))
            : [{ path: scoped[0]?.path ?? [], message: error.message }]
        const currentIssues = found.filter((issue) =>
          valuesEqual(fieldAt(latestInput.current, issue.path), fieldAt(rawSnapshot, issue.path)),
        )
        setFailures((previous) => ({
          ...previous,
          [scope]: currentIssues.length > 0 ? messages.persistence.invalid : '',
        }))
        showValidation(scope, currentIssues, explicit)
      } else {
        if (
          error instanceof TypeError ||
          (error instanceof Error && 'status' in error && Number(error.status) >= 500)
        ) {
          refresh?.()
        }
        setFailures((previous) => ({
          ...previous,
          [scope]: error instanceof Error ? error.message : messages.saveFailed,
        }))
      }
    } finally {
      submission?.finish()
      lock.current = false
      setWritingScope('')
    }
  }
  async function publish() {
    const confirmation = pageIdentity
      ? (published ? messages.entityEditor.unpublishLocale : messages.entityEditor.publishLocale)
          .replace('{language}', pageIdentity.language)
          .replace('{page}', pageIdentity.page)
          .replace('{pathname}', pageIdentity.pathname)
      : resource.manualLocales
        ? published
          ? messages.persistence.confirmUnpublish
          : messages.persistence.confirmPublish
        : published
          ? messages.entityActions.confirmUnpublish.replace('{entity}', resource.kind)
          : isLocation
            ? messages.entityActions.confirmPublish.replace('{entity}', resource.kind)
            : messages.hikeWorkflow.confirmPublish
    if (!(await confirmAdmin(published ? 'unpublish' : 'publish', confirmation)) || lock.current) {
      return
    }
    lock.current = true
    const action = published ? 'unpublish' : 'publish'
    setCommand(action)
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
        const next = record(
          await api(`locations/${id}/publication`, 'POST', { published: !published }),
        )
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
              return owner === 'hike' && field ? [{ ...issue, path: ['english', field] }] : []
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
      lock.current = false
      setCommand('')
    }
  }

  async function recalculate() {
    if (
      guardChanges ||
      busy ||
      !(await confirmAdmin('resetCalendar', messages.hikeImport.resetCalendar)) ||
      lock.current
    ) {
      return
    }
    lock.current = true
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
      lock.current = false
      setCommand('')
    }
  }

  async function remove() {
    const isHike = resource.kind === 'hike'
    const name = isHike
      ? hikeName
      : text(
          source.english_title ||
            source.name ||
            source.title ||
            record(source.content).title ||
            source.alt ||
            id,
        )
    const confirmation = (
      isHike
        ? messages.deleteHikeDetail
        : isLocation
          ? messages.entityEditor.deleteLocation
          : messages.permanentlyDeleteThisRecordRelatedContent
    )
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
    if (!confirmed || lock.current) {
      return
    }
    lock.current = true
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
      lock.current = false
      setCommand('')
    }
  }
  const stageImage = useCallback(
    async (file: File | null) => {
      const removalApproved = !file && Boolean(draftMode)
      if (removalApproved && !(await confirmAdmin('image', messages.removeThisImage))) {
        return
      }
      setImageConflict(undefined)
      setImageFailure('')
      setImageEdit({ file, key: crypto.randomUUID(), expected: imageRevision, removalApproved })
    },
    [draftMode, imageRevision],
  )
  const saveImage = useCallback(
    async (explicit: boolean) => {
      if (!imageEdit || imagePending || lock.current) {
        return false as const
      }
      const { file } = imageEdit
      if (imageError) {
        return
      }
      lock.current = true
      try {
        if (
          imageConflict !== undefined &&
          (!explicit || !(await confirmAdmin('conflict', messages.persistence.imageConflict)))
        ) {
          return
        }
        if (
          !file &&
          !imageEdit.removalApproved &&
          imageConflict === undefined &&
          !(await confirmAdmin('image', messages.removeThisImage))
        ) {
          return
        }
        setImagePending(true)
        setImageFailure('')
        const query = new URLSearchParams({ expected: imageConflict ?? imageEdit.expected })
        if (isLocation && draftMode) {
          query.set('draft_only', 'true')
        }
        const result = record(
          await api(
            draftPath(`${resource.name}/${id}/${resource.image || ''}?${query.toString()}`, owner),
            file ? 'PUT' : 'DELETE',
            file ?? undefined,
          ),
        )
        setImageRevision(text(result.image_revision) || 'none')
        setHasImage(Boolean(file))
        setImageVersion(Date.now())
        setImageEdit(null)
        setImageConflict(undefined)
        refresh?.()
      } catch (error) {
        const rejected = file && imageValidationError(error)
        if (rejected) {
          setImageEdit({ ...imageEdit, error: rejected })
          return
        }
        if (error instanceof ApiError && error.status === 412) {
          const conflict = error.issues.find((issue) => issue.path[0] === 'image')
          if (conflict) {
            setImageConflict(text(conflict.current) || 'none')
          }
          refresh?.()
        }
        setImageFailure(error instanceof Error ? error.message : messages.imageOperationFailed)
      } finally {
        lock.current = false
        setImagePending(false)
      }
    },
    [
      imageEdit,
      imagePending,
      imageError,
      imageConflict,
      isLocation,
      draftMode,
      resource,
      id,
      owner,
      refresh,
    ],
  )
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
    (next: Json, shown?: Json) => {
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
      setValue(latestInput.current)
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
    const { raw, snapshot } = sectionSubmission(schema, writable, savedValue, value)
    const fieldMatches = (field: string) =>
      ownsField(fields, ['english', field.split('.').at(-1) ?? ''])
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
    const hasChanges =
      raw.length > 0 || targetSignature.length > 0 || datasetSignature || wandSignature.length > 0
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
    return (
      <SectionSave
        supportingControls={supportingControls}
        reportedIssues={issues[scope]}
        incomplete={incomplete}
        waiting={
          hasChanges && incomplete.length > 0
            ? scope === 'cards'
              ? messages.persistence.waitCardUrl
              : messages.persistence.waitSectionInput
            : undefined
        }
        isLocked={() => lock.current}
        title={title}
        signature={
          hasChanges ? JSON.stringify([raw, targetSignature, datasetSignature, wandSignature]) : ''
        }
        autosave={automatic}
        pending={savingScope === scope}
        busy={busy || Boolean(savingScope)}
        blocked={overlap.length > 0 || routeBlocked}
        failure={
          routeBlocked
            ? messages.persistence.stageGuard
            : pendingReads?.scope === scope && pendingReads.errors.length > 0
              ? pendingReads.errors.join(' ')
              : hasChanges
                ? failures[scope]
                : undefined
        }
        save={async (explicit) => {
          const targets = [...targetSaves.current].flatMap(([field, capture]) =>
            fieldMatches(field) ? [capture] : [],
          )
          const { scoped, snapshot } = sectionSubmission(
            schema,
            writable,
            savedValue,
            latestInput.current,
          )
          await save(scope, scoped, explicit, snapshot, targets, writable)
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
          section.id === 'englishContent'
            ? { ...section, fields: section.fields.filter((key) => key !== 'tag_ids') }
            : section,
        )
      : fieldSections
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
            additionalFields:
              isLocation && sectionId === 'englishContent'
                ? {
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
                : undefined,
          })
        }
        captions={
          resource.manualLocales
            ? messages.entityEditor.pageCaptions
            : isLocation
              ? messages.entityEditor.locationCaptions
              : undefined
        }
        sectionForm={
          id
            ? (section, children) => {
                const scope = section.id
                return renderSave(scope, section.title, section.group.fields, children)
              }
            : undefined
        }
        sections={sections}
        references={referencesFor(resource, value, id)}
        value={value}
        context={context}
        baseline={savedValue}
        label={resource.label}
        onChange={changeValue}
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

  const clearImageEdit = useCallback(() => {
    setImageEdit(null)
    setImageFailure('')
    setImageConflict(undefined)
  }, [])

  const imageControls = useMemo(() => {
    if (!resource.image) {
      return null
    }
    const preview = hasImage && failedImagePreview !== imageVersion && (
      <ImagePreview
        src={`/api/admin/backend/${resource.name}/${id}/${resource.image}?preview=${String(imageVersion)}`}
        alt={messages.imagePreview}
        fitPanel={false}
        width={1920}
        height={1080}
        onError={() => {
          setFailedImagePreview(imageVersion)
        }}
      />
    )
    const controls = (
      <Stack gap={1} alignItems="flex-start" minWidth={0}>
        <EditorActionRow inline>
          <UploadButton
            label={hasImage ? messages.hikeEditor.replaceImage : messages.hikeEditor.uploadImage}
            inputLabel={messages.image}
            disabled={busy || Boolean(savingScope)}
            accept={resource.imageAccept}
            onFiles={([file]) => void stageImage(file)}
          />
          {hasImage && (
            <Button
              variant="outlined"
              color="primary"
              disabled={busy || Boolean(savingScope)}
              onClick={() => void stageImage(null)}
            >
              {messages.removeImage}
            </Button>
          )}
        </EditorActionRow>
        {imageEdit?.file && (
          <PendingUploadRow
            name={imageEdit.file.name}
            error={imageError}
            pending={imagePending}
            removeLabel={messages.cancel}
            onRemove={clearImageEdit}
          />
        )}
        {imageEdit && !imageEdit.file && (
          <PendingImageOperation
            label={messages.persistence.selectedRemoval}
            pending={imagePending}
            onCancel={clearImageEdit}
          />
        )}
      </Stack>
    )
    const persistence = (
      <PersistenceControls
        automatic={Boolean(draftMode && (imageEdit?.file !== null || imageEdit.removalApproved))}
        signature={imageEdit?.key ?? ''}
        pending={imagePending}
        blocked={busy || Boolean(savingScope)}
        operation={imageEdit?.file ? messages.persistence.uploading : messages.persistence.deleting}
        action={messages.persistence.saveImage}
        invalid={Boolean(imageError)}
        waiting={imageError}
        failure={imageError ? undefined : imageFailure}
        onSave={saveImage}
      />
    )
    return (
      <Stack>
        <Panel
          title={messages.editor.logo}
          entity={entity}
          formWidth="wide"
          dirty={Boolean(imageEdit)}
        >
          <Stack direction="row" flexWrap="wrap" alignItems="flex-start" gap={1.5}>
            {preview}
            {controls}
          </Stack>
        </Panel>
        {persistence}
      </Stack>
    )
  }, [
    resource,
    hasImage,
    failedImagePreview,
    imageVersion,
    id,
    busy,
    savingScope,
    stageImage,
    imageEdit,
    imageError,
    imagePending,
    clearImageEdit,
    draftMode,
    imageFailure,
    saveImage,
    entity,
  ])
  function specialist(sectionId: string) {
    if (sectionId === 'supplementary') {
      return (
        <EditorSection
          sectionId="supplementary"
          title={messages.hikeEditor.sections.tracking}
          progress={
            datasets.hasDatasets || fieldScopeHasData(schema, value, scopes.supplementary)
              ? 'ready'
              : datasets.saved.data
                ? 'optional'
                : 'unknown'
          }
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
          <StableGallery
            savedCover={text(source.cover_photo_id) || null}
            onCoverSaved={refresh}
            hikeId={id}
            translationMissing={blockerSections.has('gallery')}
            onDirtyChange={setGalleryDirty}
            onWriteChange={trackRelatedWrite}
          />
        )
      case 'achievements':
        return (
          <StableAchievements
            hikeId={id}
            translationMissing={blockerSections.has('achievements')}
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
            nestedDirty={Boolean(imageEdit)}
            title={messages.image}
            progress={hasImage ? 'ready' : 'optional'}
          >
            {imageControls}
          </EditorSection>
        )
      case 'publish':
        return (
          <EntityAction
            variant="contained"
            disabled={
              busy ||
              guardChanges ||
              Boolean(publicationRestriction) ||
              (isLocation && published && !locationDependencies)
            }
            onClick={() => void publish()}
          >
            {entityActionLabel(actionWasPublished ? 'unpublish' : 'publish', resource.kind)}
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
  const requiredTranslations = Object.entries(missingTranslations)
    .filter(([, missing]) => missing === 'required')
    .map(([field]) => field)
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
      (item) => item.field_type.startsWith('location.') && item.owner.id === locationId,
    )
      ? ['location_id']
      : []),
  ]
  async function changeAutomation(group: string, action: WandAction) {
    if (!id || lock.current || guardChanges) {
      return
    }
    lock.current = true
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
      lock.current = false
      setWritingScope('')
    }
  }
  function editHikeFields(next: Json, shown?: Json) {
    const touched = changes(shown ?? automationEdits.displayed, next)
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
    )
  }
  function hikeFields(scope: HikeFieldScope) {
    return (
      <HikeAutomation.Provider
        value={{
          groups: automationEdits.groups,
          dirtyFields: automationEdits.dirtyFields,
          timeZone: text(source.time_zone) || undefined,
          blocked: busy || Boolean(savingScope) || lock.current,
          onAction: (group, action) => {
            if (!lock.current) {
              setFailures((previous) => ({ ...previous, [scope]: '' }))
              return automationEdits.stage(group, action, automationEdits.forFields(scopes[scope]))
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
  const blockerSections = new Set<string>([
    ...translationBlockers.map((item) => hikeTranslationBlockerSection(item.field_type)),
    ...requiredTranslations.map((field) => hikeTranslationBlockerSection(field)),
  ])
  const optionalMissingSections = new Set<string>(
    Object.entries(missingTranslations).flatMap(([field, missing]) =>
      missing === 'optional' ? [hikeTranslationBlockerSection(field)] : [],
    ),
  )
  const workspace = hikeWorkspaceSections.map<SectionInfo>(([sectionId, title]) => {
    const owned = Object.hasOwn(scopes, sectionId) ? scopes[sectionId as HikeFieldScope] : []
    const required = sectionId === 'journey' || sectionId === 'route'
    const missing =
      blockerSections.has(sectionId) ||
      missingFields.some((path) => ownsField(owned, path.split('.')))
    const progress = missing
      ? 'missing'
      : required || fieldScopeHasData(schema, value, owned)
        ? 'ready'
        : 'optional'
    return {
      id: sectionId,
      title,
      required,
      progress: owned.length === 0 && !missing ? 'unknown' : progress,
      optionalTranslationsMissing: optionalMissingSections.has(sectionId),
      summary:
        sectionId === 'cards' ? groups.find((group) => group.id === sectionId)?.summary : undefined,
    }
  })
  const publication = isLocation || hikeEditor || resource.manualLocales ? { published } : undefined
  const publicationRestriction = locationUnpublishBlocked
    ? messages.entityEditor.locationUnpublishDependencies
    : hikeEditor && published && hikeStatus === 'ongoing'
      ? messages.hikeImport.unpublishOngoing
      : undefined
  const activeCommand =
    command || (pendingReads?.sections.length ? pendingReads.command : undefined)
  const actionWasPublished =
    activeCommand === 'unpublish' || (activeCommand !== 'publish' && published)
  const entityProgress =
    activeCommand &&
    {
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
  const editor = (
    <EditorSections
      linked
      sequentialNavigation
      disableUnavailableLinks={hikeEditor}
      indicateDirty
      initialSection={
        hikeEditor
          ? (hikeSection && hikeSectionAliases[hikeSection]) || hikeSection || 'journey'
          : resource.manualLocales
            ? 'publication'
            : groups[0]?.id
      }
      aliases={hikeEditor ? hikeSectionAliases : undefined}
      structure={hikeEditor ? workspace : editorStructure(resource, groups)}
    >
      {(sections) => (
        <>
          {workspaceHeader}
          {needsDiscovery && discovery.error && (
            <ReadError message={discovery.error} retry={discovery.refresh} />
          )}
          {hikeEditor && (
            <>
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
              draftMode && (relatedWrites > 0 || savingScope || imagePending),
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
