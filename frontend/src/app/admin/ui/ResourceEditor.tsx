'use client'

import {
  Fragment,
  useCallback,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material'
import { Languages } from 'lucide-react'
import { EditorFieldset } from './EditorFieldset'
import { EditorActionRow } from './EditorActions'
import { EditorHeading } from './EditorHeading'
import { editorPanelLayout } from './EntityEditorPanels'
import { PageLocaleIdentity } from './PageLocaleIdentity'
import { UploadButton } from './UploadButton'

import { HikeDraftEditing } from './HikeWorkspace/EditingTextField'
import { DraftBadge } from './DraftBadge'
import { UnsavedBadge } from './UnsavedBadge'
import { Panel } from './EditorPanels'
import { EditorWorkspace } from './EditorWorkspace'
import { PendingUploadRow } from './PendingUploadRow'
import { HikeFields } from './HikeWorkspace/HikeFields'

import { DraftOwner, draftPath, PersistenceControls, OperationStatus } from './PersistenceControls'
import { EditorGroup } from './EditorGroup'
import { EditorRecord } from './EditorRecord'
import { useEditorRead } from './useEditorRead'
import { ReadError } from './ReadError'
import { EditorRelationships } from './EditorRelationships'
import { EntityHeader } from './EntityHeader'
import { HikeImport } from './HikeImport'
import { OvernightStaysEditor } from './OvernightStaysEditor'
import { StageCompletionsEditor } from './StageCompletionsEditor'
import { GalleryEditor } from './GalleryEditor'
import { AchievementsEditor } from './AchievementsEditor'
import { useAdminFeedback } from './useAdminFeedback'
import { AdminMessage } from './AdminMessage'
import { ImagePreview } from './ImagePreview'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { Fields } from './Fields'
import { TranslationEditor } from './Translations'
import { FieldConflicts } from './FieldConflicts'
import { SectionSave, revealIssues, type FieldIssue } from './SectionSave'
import { useEditableRecord } from './useEditableRecord'
import { LifecycleStatus } from './LifecycleStatus'
import {
  hikeWorkspaceSections,
  hikeSectionAliases,
  hikeFieldScopes,
  ownsField,
  type HikeFieldScope,
} from '@/admin/hikeWorkspace'
import { confirmAdmin } from '@/admin/confirm'
import { editorStructure, editorFieldSections, isFieldSection } from '@/admin/editorStructure'
import { saveFormShortcut } from '@/admin/shortcuts'
import {
  hikeTranslationLocales,
  initialHikeSection,
  isHikePublicationField,
  unfinishedHikeSection,
} from '@/admin/hikeWorkflow'
import { resourceIdentity } from '@/admin/entities'
import { adminHref, isHikeChild, hikeSectionHref } from '@/admin/routes'
import { photoAccept } from '@/admin/uploads'
import messages from '@/admin/messages/en.json'
import { pageLocaleIdentity } from '@/admin/pageLocale'
import { api, ApiError } from '@/admin/client'
import { changes, fieldAt, withField, type Change } from '@/admin/persistence'
import { canPopulateHikeSection } from '@/admin/hikeAutomation'
import {
  fieldApplies,
  prepareDraft,
  prepareWrite,
  sectionSubmission,
} from '@/admin/fieldConditions'
import {
  text,
  initialValue,
  geographicLabelResource,
  record,
  referencesFor,
  editorSchema,
  supportsTranslations,
  writeValue,
  valuesEqual,
  type Json,
  type Resource,
} from '@/admin/resources'

const stageRouteFields = [
  'track_collection_id',
  'location_id',
  'route_scope',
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
  hikeId?: string
  onDirtyChange: (dirty: boolean) => void
}

async function readOngoingHike(signal: AbortSignal) {
  return record(await api('settings/mapshare/discovery', 'GET', undefined, signal)).ongoing === true
}

export function ResourceEditor({ resource, recordId, hikeId, onDirtyChange }: EditorProps) {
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
      if (isHikeChild(name) && saved.hike_id) {
        const owner = record(
          await api('hikes/' + text(saved.hike_id) + '?locale=en', 'GET', undefined, signal),
        )
        saved.owner_published = owner.published
      }
      // A retry can overlap a write. Prefer the snapshot acknowledged since this read began.
      return atStart === lastWrite.current || !lastWrite.current ? saved : lastWrite.current
    },
    [name, id],
  )
  if (!id && resource.kind === 'hike') {
    return (
      <>
        <EntityHeader entity="hike" name={messages.create + ' ' + resource.kind} />
        <HikeImport
          onDirtyChange={onDirtyChange}
          onSaved={(nextId) => {
            onDirtyChange(false)
            window.location.replace(adminHref(resource.name, nextId))
          }}
        />
      </>
    )
  }
  const props = { resource, id, hikeId, onDirtyChange, acknowledge }
  return id ? (
    <EditorRecord key={adminHref(name, id, ...(hikeId ? [hikeId] : []))} read={read}>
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
  hikeId,
  refresh,
  acknowledge,
  refreshing = false,
}: Omit<EditorProps, 'recordId'> & {
  saved: Json
  acknowledge: (snapshot: Record<string, Json>) => void
  id: string
  refresh?: () => void
  refreshing?: boolean
}) {
  const [source, setSource] = useState(() => record(saved))
  const needsDiscovery = resource.kind === 'hike' && source.status !== 'ongoing'
  const discovery = useEditorRead(needsDiscovery ? readOngoingHike : undefined)
  const ongoingUnavailable = needsDiscovery && (discovery.data ?? true)
  const entity = resourceIdentity(resource.name, source.kind)
  const isLocation = resource.name === 'locations'
  const isRegion = resource.name === 'regions'
  const composed = isLocation || isRegion || Boolean(resource.manualLocales)
  const pageIdentity = resource.manualLocales
    ? pageLocaleIdentity(source.page_key, source.locale)
    : undefined
  const [published, setPublished] = useState(source.published !== false)
  const [translationLocales, setTranslationLocales] = useState(() =>
    hikeTranslationLocales(source.available_translations),
  )
  const schema = editorSchema(resource)
  const scopes = hikeFieldScopes(schema)
  const edits = useEditableRecord(() => (id ? writeValue(schema, saved) : initialValue(schema)))
  const { value, baseline: savedValue, edit: setValue } = edits
  const latestInput = useRef(value)
  useLayoutEffect(() => {
    latestInput.current = value
  }, [value])
  const lock = useRef(false)
  const [savingScope, setSavingScope] = useState('')
  const [issues, setIssues] = useState<Record<string, FieldIssue[]>>({ publish: [] })
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [translationDirty, setTranslationDirty] = useState(false)
  const [czechLabelDirty, setCzechLabelDirty] = useState(false)
  const [labelDirty, setLabelDirty] = useState(false)
  const [importDirty, setImportDirty] = useState(false)

  const [imageEdit, setImageEdit] = useState<{
    file: File | null
    key: string
    expected: string
    removalApproved: boolean
  } | null>(null)
  const [imagePending, setImagePending] = useState(false)
  const invalidImage = Boolean(
    imageEdit?.file && imageEdit.file.size > (resource.imageMaxBytes || 0),
  )
  const [imageFailure, setImageFailure] = useState('')
  const [imageConflict, setImageConflict] = useState<string>()
  const [imageRevision, setImageRevision] = useState(text(source.image_revision) || 'none')
  const owner =
    resource.kind === 'hike' && !published
      ? id
      : isHikeChild(resource.name) && source.owner_published === false
        ? text(source.hike_id)
        : null
  const draftMode =
    Boolean(owner) || (!published && (resource.kind === 'hike' || resource.manualLocales))

  const hikeSection = resource.kind === 'hike' ? initialHikeSection(savedValue, saved) : undefined
  const [galleryDirty, setGalleryDirty] = useState(false)
  const [achievementsDirty, setAchievementsDirty] = useState(false)
  const [overnightsDirty, setOvernightsDirty] = useState(false)
  const [stagesDirty, setStagesDirty] = useState(false)
  const [stageEditorVersion, setStageEditorVersion] = useState(0)
  const [awaitingImportedSnapshot, setAwaitingImportedSnapshot] = useState(false)
  const [overnightImportVersion, setOvernightImportVersion] = useState(0)
  const dirty =
    !valuesEqual(value, savedValue) ||
    Boolean(imageEdit) ||
    translationDirty ||
    czechLabelDirty ||
    labelDirty ||
    galleryDirty ||
    achievementsDirty ||
    overnightsDirty ||
    stagesDirty
  // Multiple related rows can save independently. Protect writes without labelling reads as edits.
  const [relatedWrites, setRelatedWrites] = useState(0)
  const trackRelatedWrite = useCallback((started: boolean) => {
    setRelatedWrites((count) => count + (started ? 1 : -1))
  }, [])
  const guardChanges = dirty || importDirty || relatedWrites > 0 || Boolean(savingScope)
  const [imageVersion, setImageVersion] = useState(Date.now)
  const [hasImage, setHasImage] = useState(
    resource.kind === 'hike' ? Boolean(source.cover_image_url) : Boolean(source.logo_url),
  )
  const [failedCoverPreview, setFailedCoverPreview] = useState<number>()
  const [hasGeographicLabel, setHasGeographicLabel] = useState(source.has_geographic_label === true)
  const [command, setCommand] = useState<'' | 'publish' | 'delete'>('')
  const writing = Boolean(command)
  const busy = imagePending || writing || refreshing || relatedWrites > 0
  const { feedback, show: setMessage } = useAdminFeedback()
  const { status: hikeStatus, track_collection_id: hikeTemplate } = record(savedValue)
  // A new server snapshot updates the baseline without replacing mounted form controls.
  const [previousSnapshot, setPreviousSnapshot] = useState(saved)
  if (saved !== previousSnapshot) {
    setPreviousSnapshot(saved)
    if (awaitingImportedSnapshot) {
      setAwaitingImportedSnapshot(false)
      setOvernightImportVersion((version) => version + 1)
    }
    const next = record(saved)
    const baseline = writeValue(schema, next)
    setSource(next)
    const nextRevision = text(next.image_revision) || 'none'
    if (nextRevision !== imageRevision) {
      setImageVersion(Date.now())
    }
    setImageRevision(nextRevision)
    setStageEditorVersion((version) => version + 1)
    edits.accept(baseline)
    setHasGeographicLabel(next.has_geographic_label === true)
    setPublished(next.published !== false)
    setTranslationLocales(hikeTranslationLocales(next.available_translations))
    setHasImage(resource.kind === 'hike' ? Boolean(next.cover_image_url) : Boolean(next.logo_url))
  }
  useEffect(() => {
    onDirtyChange(guardChanges || writing)
    return () => {
      onDirtyChange(false)
    }
  }, [guardChanges, writing, onDirtyChange])

  // A concurrent reassignment can arrive with a refresh. Keep this editor mounted
  // until every local change has been acknowledged before following its new owner.
  useEffect(() => {
    const owner = text(source.hike_id)
    if (id && isHikeChild(resource.name) && owner && owner !== hikeId && !guardChanges && !busy) {
      window.location.replace(adminHref('hikes', owner, resource.name, id) + window.location.hash)
    }
  }, [source.hike_id, id, resource.name, hikeId, guardChanges, busy])

  function report(scope: string, found: FieldIssue[]) {
    setIssues((previous) => ({ ...previous, [scope]: found }))
  }
  function showValidation(scope: string, found: FieldIssue[], explicit: boolean) {
    report(scope, found)
    if (explicit && found.length > 0) {
      revealIssues(found)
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
  async function save(scope: string, scoped: Change[], explicit: boolean, rawSnapshot = value) {
    if (busy || lock.current) {
      return
    }
    if (id && scoped.length === 0) {
      edits.accept(savedValue, changes(savedValue, rawSnapshot))
      report(scope, [])
      return true
    }
    const submitted = id
      ? scoped.reduce((base, edit) => withField(base, edit.path, edit.value), savedValue)
      : prepareWrite(schema, value)
    lock.current = true
    setSavingScope(scope)
    setFailures((previous) => ({ ...previous, [scope]: '' }))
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
      if (
        resource.kind === 'hike' &&
        record(savedValue).status === 'ongoing' &&
        data.status === 'completed'
      ) {
        const cutoff = text(data.actual_end_at) || new Date().toISOString()
        const preview = record(
          await api(`hikes/${id}/completion-preview?cutoff=${encodeURIComponent(cutoff)}`, 'POST'),
        )
        const finish = new Date(text(preview.end_at)).toLocaleString(undefined, {
          timeZone: text(data.time_zone),
          timeZoneName: 'short',
        })
        if (
          !(await confirmAdmin(
            'complete',
            messages.confirmCompletion
              .replace('{time}', finish)
              .replace('{points}', text(preview.retained_points)),
          ))
        ) {
          return
        }
      }
      const context: Record<string, Json> = {}
      if (resource.kind === 'hike' || resource.manualLocales) {
        context.published = published
      }
      if (resource.manualLocales) {
        context.page_key = record(savedValue).page_key
        context.locale = record(savedValue).locale
      }
      if (resource.kind === 'hike') {
        context.status = hikeStatus
      }
      const saved = record(
        id
          ? await api(
              draftPath(
                `${resource.name}/${id}`,
                isHikeChild(resource.name) && !explicit ? owner : null,
              ),
              'PATCH',
              {
                changes: scoped,
                context,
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
                : submitted || {},
            ),
      )

      if (!id) {
        onDirtyChange(false)
        window.location.replace(adminHref(resource.name, text(saved.id)))
        return
      }
      acknowledge(saved)
      setSource((previous) => ({ ...previous, ...saved }))
      setPublished(saved.published !== false)
      setHasGeographicLabel(saved.has_geographic_label === true)
      const next = record(submitted)
      const previous = record(savedValue)
      if (
        resource.stageCompletions &&
        stageRouteFields.some((field) => next[field] !== previous[field])
      ) {
        setStageEditorVersion((version) => version + 1)
      }
      const persisted = writeValue(schema, saved)
      // Use the raw submitted input as the acknowledgement point when the wire format was normalized.
      const captured = scoped.map((change) => ({
        ...change,
        value: fieldAt(rawSnapshot, change.path),
      }))
      edits.accept(persisted, captured)
      report(scope, [])
      return true
    } catch (error) {
      if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 412
      ) {
        refresh?.()
        setFailures((previous) => ({ ...previous, [scope]: messages.persistence.changed }))
      } else if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 422
      ) {
        const found =
          error.issues.length > 0
            ? error.issues.map((issue) => editorIssue(issue))
            : [{ path: scoped[0]?.path ?? [], message: error.message }]
        const currentIssues = found.filter((issue) =>
          valuesEqual(fieldAt(latestInput.current, issue.path), fieldAt(value, issue.path)),
        )
        setFailures((previous) => ({
          ...previous,
          [scope]:
            resource.kind !== 'hike' || currentIssues.length > 0
              ? messages.persistence.invalid
              : '',
        }))
        showValidation(scope, currentIssues, explicit && latestInput.current === value)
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
      lock.current = false
      setSavingScope('')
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
        : messages.hikeWorkflow.confirmPublish
    if (!(await confirmAdmin(published ? 'unpublish' : 'publish', confirmation))) {
      return
    }
    setCommand('publish')
    report('publish', [])
    setMessage('', 'publish')
    try {
      if (resource.manualLocales) {
        const next = record(await api(`${resource.name}/${id}/publication`, 'POST', source))
        acknowledge(next)
        setSource(next)
        setPublished(next.published === true)
        edits.accept(writeValue(schema, next))
      } else {
        await api(
          `hike-imports/${id}/publish?expected=${encodeURIComponent(text(source.publication_revision))}`,
          'POST',
        )
        setPublished(true)
      }
      refresh?.()
    } catch (error) {
      if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 422
      ) {
        const found = error.issues.map((issue) => editorIssue(issue))
        if (hikeEditor) {
          const actionable = found.filter((issue) => isHikePublicationField(issue.path, hikeStatus))
          if (actionable.length > 0) {
            report('publish', actionable)
            requestAnimationFrame(() => {
              revealIssues(actionable)
            })
            return
          }
        } else {
          showValidation('publish', found, true)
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
          setMessage(messages.hikeWorkflow.publicationChanged, 'publish', 'info')
          return
        }
      }
      setMessage(
        error instanceof Error ? error.message : messages.saveFailed,
        'publish',
        hikeEditor ? 'warning' : 'error',
      )
    } finally {
      setCommand('')
    }
  }

  async function remove() {
    if (
      !(await confirmAdmin(
        'delete',
        (resource.kind === 'hike'
          ? messages.deleteHikeDetail
          : isLocation
            ? messages.entityEditor.deleteLocation
            : isRegion
              ? messages.entityEditor.deleteRegion
              : messages.permanentlyDeleteThisRecordRelatedContent
        )
          .replace('{kind}', resource.kind)
          .replace(
            '{name}',
            text(
              source.english_title ||
                source.name ||
                source.title ||
                record(source.content).title ||
                source.alt ||
                id,
            ),
          ),
        resource.kind,
      ))
    ) {
      return
    }
    setCommand('delete')
    setMessage('')
    try {
      await api(`${resource.name}/${id}`, 'DELETE')
      onDirtyChange(false)
      window.location.replace(
        hikeId && isHikeChild(resource.name)
          ? hikeSectionHref(hikeId, resource.name)
          : adminHref(resource.name),
      )
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.deleteFailed, 'delete')
    } finally {
      setCommand('')
    }
  }
  async function stageImage(file: File | null) {
    const removalApproved = !file && Boolean(draftMode)
    if (removalApproved && !(await confirmAdmin('image', messages.removeThisImage))) {
      return
    }
    setImageConflict(undefined)
    setImageFailure('')
    setImageEdit({ file, key: crypto.randomUUID(), expected: imageRevision, removalApproved })
  }
  async function saveImage(explicit: boolean) {
    if (!imageEdit || imagePending) {
      return
    }
    const { file } = imageEdit
    if (invalidImage) {
      return
    }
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
    try {
      const expected = imageConflict ?? imageEdit.expected
      const result = record(
        await api(
          draftPath(
            `${resource.name}/${id}/${resource.image || ''}?expected=${encodeURIComponent(expected)}`,
            owner,
          ),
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
      if (error instanceof ApiError && error.status === 412) {
        const conflict = error.issues.find((issue) => issue.path[0] === 'image')
        if (conflict) {
          setImageConflict(text(conflict.current) || 'none')
        }
        refresh?.()
      }
      setImageFailure(error instanceof Error ? error.message : messages.imageOperationFailed)
    } finally {
      setImagePending(false)
    }
  }
  function feedbackAt(target: string) {
    return feedback.message && feedback.target === target ? (
      <AdminMessage
        message={feedback.message}
        severity={feedback.severity}
        persistence={
          feedback.target === 'save'
            ? feedback.severity === 'success'
              ? 'saved'
              : 'failed'
            : undefined
        }
      />
    ) : null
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
  const fieldIssues = Object.fromEntries(
    Object.values(issues)
      .flat()
      .map((issue) => [issue.path.join('.'), issue.message]),
  )
  const hikeEditor = Boolean(id && resource.kind === 'hike')
  const globalFeedback = useRef<HTMLDivElement>(null)
  const showPublicationError = hikeEditor && issues.publish.length > 0
  const showPublicationFeedback =
    hikeEditor && !published && feedback.target === 'publish' && Boolean(feedback.message)
  useEffect(() => {
    if (showPublicationError || showPublicationFeedback) {
      globalFeedback.current?.focus()
    }
  }, [showPublicationError, showPublicationFeedback])
  function changeValue(next: Json) {
    const changedPaths = changes(value, next)
    const touched = hikeEditor
      ? Object.entries(scopes)
          .filter(([, fields]) => changedPaths.some((edit) => ownsField(fields, edit.path)))
          .map(([id]) => ({ id }))
      : editorFieldSections(schema, next).filter((section) =>
          changedPaths.some((edit) => section.group.fields.includes(edit.path[0])),
        )
    setFailures((previous) => ({
      ...previous,
      ...Object.fromEntries(touched.map((section) => [section.id, ''])),
    }))

    setIssues((previous) =>
      Object.fromEntries(
        Object.entries(previous).map(([scope, items]) => [
          scope,
          items.filter(
            (issue) =>
              !changedPaths.some(
                (change) =>
                  change.path.every((part, index) => issue.path[index] === part) ||
                  issue.path.every((part, index) => change.path[index] === part),
              ),
          ),
        ]),
      ),
    )
    const draft = record(next)
    if (
      record(value).status === 'ongoing' &&
      draft.status === 'completed' &&
      !draft.actual_end_at
    ) {
      setValue(
        prepareDraft(schema, {
          ...draft,
          actual_end_at: new Date().toISOString(),
        }),
      )
    } else {
      setValue(prepareDraft(schema, next))
    }
  }
  async function changeHikeRelationship(field: 'location_id' | 'track_collection_id', next: Json) {
    const current = record(latestInput.current)
    if (current[field] === next) {
      return
    }
    const changingLocation = field === 'location_id'
    const hasTemplate = Boolean(current.track_collection_id)
    if (current[field] || (changingLocation && hasTemplate)) {
      const confirmed = await confirmAdmin(
        changingLocation ? 'changeLocation' : 'changeRouteTemplate',
        changingLocation
          ? hasTemplate
            ? messages.hikeEditor.changeLocationWithTemplate
            : messages.hikeEditor.changeLocation
          : messages.hikeEditor.changeRouteTemplate,
      )
      if (!confirmed) {
        return
      }
    }
    const latest = record(latestInput.current)
    if (
      latest.location_id !== current.location_id ||
      latest.track_collection_id !== current.track_collection_id
    ) {
      return
    }
    changeValue({
      ...latest,
      [field]: next,
      ...(changingLocation && { track_collection_id: null }),
    })
  }
  function renderSave(scope: string, title: string, fields: string[], children: ReactNode) {
    const { snapshot, raw, scoped } = sectionSubmission(schema, fields, savedValue, value)
    const cards = record(value).cards
    const savedCards = record(savedValue).cards
    // initialValue leaves the required URL null. Clearing a typed URL yields an empty string
    // and follows the normal validation path, even before the first successful save.
    const waitingForCard =
      hikeEditor &&
      scope === 'cards' &&
      Array.isArray(cards) &&
      cards.some(
        (card) =>
          record(card).url === null &&
          !(Array.isArray(savedCards) && savedCards.some((saved) => valuesEqual(saved, card))),
      )
    const overlap = edits.conflicts.filter((path) => ownsField(fields, path))
    const routeBlocked =
      stagesDirty && raw.some((change) => stageRouteFields.some((key) => key === change.path[0]))
    const automatic = Boolean(
      draftMode && !raw.some((change) => ['status', 'hike_id'].includes(change.path[0])),
    )
    return (
      <SectionSave
        reportedIssues={hikeEditor && scope === 'cards' ? (issues[scope] ?? []) : undefined}
        waiting={waitingForCard ? messages.persistence.waitCardUrl : undefined}
        isLocked={() => lock.current}
        title={title}
        signature={raw.length > 0 ? JSON.stringify(raw) : ''}
        autosave={automatic}
        pending={savingScope === scope}
        busy={busy || Boolean(savingScope)}
        blocked={overlap.length > 0 || routeBlocked}
        failure={
          routeBlocked
            ? messages.persistence.stageGuard
            : raw.length > 0
              ? failures[scope]
              : undefined
        }
        save={async (explicit) => {
          await save(scope, scoped, explicit, snapshot)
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
    const formFields = (
      <Fields
        schema={schema}
        issues={fieldIssues}
        readinessHint={isLocation || isRegion ? messages.entityEditor.storageRequired : undefined}
        sectionLayout={
          composed
            ? (sectionId) =>
                editorPanelLayout({
                  resource: resource.name,
                  sectionId,
                  entity,
                  value,
                  baseline: id ? savedValue : undefined,
                })
            : undefined
        }
        captions={
          resource.manualLocales
            ? messages.entityEditor.pageCaptions
            : isLocation
              ? messages.entityEditor.locationCaptions
              : isRegion
                ? { name: messages.entityEditor.name }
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
        sections={fieldSections}
        references={referencesFor(resource, value)}
        value={value}
        context={{
          draftStorage: Boolean(draftMode || (!id && resource.manualLocales)),
          regionNames: Array.isArray(source.regions)
            ? Object.fromEntries(
                source.regions.map((region) => [
                  text(record(region).id),
                  text(record(region).name),
                ]),
              )
            : undefined,
          durationDays: source.duration_days,
          schema: schema.title || '',
          value,
          ongoingUnavailable,
        }}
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
        spacing={2}
        onKeyDown={saveFormShortcut}
        onSubmit={(event) => {
          event.preventDefault()
          void save('create', [], true)
        }}
      >
        <EditorFieldset disabled={Boolean(savingScope)}>{formFields}</EditorFieldset>
        <Button variant="contained" type="submit" disabled={Boolean(savingScope)}>
          {resource.manualLocales ? messages.persistence.createDraft : messages.save}
        </Button>
        {savingScope && <OperationStatus label={messages.persistence.saving} />}
        {failures.create && <Alert severity="error">{failures.create}</Alert>}
      </Stack>
    )
  }

  function clearImageEdit() {
    setImageEdit(null)
    setImageFailure('')
    setImageConflict(undefined)
  }

  function imageControls() {
    if (!resource.image) {
      return null
    }
    const preview = hasImage && failedCoverPreview !== imageVersion && (
      <ImagePreview
        src={`/api/admin/backend/${resource.name}/${id}/${resource.image}?preview=${String(imageVersion)}`}
        alt={messages.imagePreview}
        fitPanel={false}
        width={1920}
        height={1080}
        onError={() => {
          setFailedCoverPreview(imageVersion)
        }}
      />
    )
    const controls = (
      <>
        {hikeEditor ? (
          <EditorActionRow inline>
            <UploadButton
              label={hasImage ? messages.hikeEditor.replaceImage : messages.hikeEditor.uploadImage}
              inputLabel={messages.image}
              disabled={busy || Boolean(savingScope)}
              accept={photoAccept}
              onFiles={([file]) => void stageImage(file)}
            />
            {hasImage && (
              <Button
                variant="outlined"
                color="error"
                disabled={busy || Boolean(savingScope)}
                onClick={() => void stageImage(null)}
              >
                {messages.removeImage}
              </Button>
            )}
          </EditorActionRow>
        ) : (
          <>
            <TextField
              label={messages.image}
              type="file"
              slotProps={{
                inputLabel: { shrink: true },
                htmlInput: { accept: 'image/jpeg,image/png,image/webp' },
              }}
              disabled={busy || Boolean(savingScope)}
              onChange={(event) => {
                const input = event.target as HTMLInputElement
                const file = input.files?.[0]
                if (file) {
                  void stageImage(file)
                  input.value = ''
                }
              }}
            />
            {hasImage && (
              <Button
                variant="outlined"
                disabled={busy || Boolean(savingScope)}
                onClick={() => {
                  void stageImage(null)
                }}
              >
                {messages.removeImage}
              </Button>
            )}
          </>
        )}
        {imageEdit &&
          (hikeEditor && imageEdit.file ? (
            <PendingUploadRow
              name={imageEdit.file.name}
              error={invalidImage ? messages[resource.imageLimitMessage] : undefined}
              pending={imagePending}
              onRemove={clearImageEdit}
            />
          ) : (
            <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
              {imageEdit.file?.name ?? messages.persistence.selectedRemoval}
              {invalidImage && (
                <Typography color="error">{messages[resource.imageLimitMessage]}</Typography>
              )}
              <Button disabled={imagePending} onClick={clearImageEdit}>
                {messages.cancel}
              </Button>
            </Stack>
          ))}
      </>
    )
    const persistence = (
      <PersistenceControls
        automatic={Boolean(draftMode && (imageEdit?.file !== null || imageEdit.removalApproved))}
        signature={imageEdit?.key ?? ''}
        pending={imagePending}
        blocked={writing || Boolean(savingScope)}
        operation={imageEdit?.file ? messages.persistence.uploading : messages.persistence.deleting}
        action={messages.persistence.saveImage}
        invalid={invalidImage}
        failure={invalidImage ? undefined : imageFailure}
        onSave={saveImage}
      />
    )
    return hikeEditor ? (
      <Stack>
        <Stack
          direction="row"
          flexWrap="wrap"
          alignItems="flex-start"
          gap={1.5}
          sx={{ '& > :has(> img)': { width: 'fit-content', maxWidth: 'min(320px,100%)' } }}
        >
          {preview}
          <Stack gap={1}>{controls}</Stack>
        </Stack>
        {persistence}
      </Stack>
    ) : (
      <Stack>
        <Panel title={messages.editor.logo} entity={entity}>
          <Stack direction="row" flexWrap="wrap" alignItems="flex-start" gap={1.5}>
            {preview}
            <Stack gap={1}>{controls}</Stack>
          </Stack>
        </Panel>
        {persistence}
      </Stack>
    )
  }
  const [svInput, setSvInput] = useState('')
  const [csInput, setCsInput] = useState('')
  const swedishGeoSave = useRef<(explicit: boolean) => Promise<boolean>>(null)
  const czechGeoSave = useRef<(explicit: boolean) => Promise<boolean>>(null)
  const [geoSaving, setGeoSaving] = useState(false)
  const [geoFailed, setGeoFailed] = useState(false)
  const sourceEnglish = record(value).english
  const missingGeoSource =
    !hasGeographicLabel &&
    !text(record(sourceEnglish).geographic_label).trim() &&
    (labelDirty || czechLabelDirty)
  const labelChanged =
    record(sourceEnglish).geographic_label !== record(record(savedValue).english).geographic_label
  const [geoAvailability, setGeoAvailability] = useState<Partial<Record<string, boolean>>>({})
  const reportGeoAvailability = useCallback((language: string, available: boolean) => {
    setGeoAvailability((previous) =>
      previous[language] === available ? previous : { ...previous, [language]: available },
    )
  }, [])
  function importControls() {
    return (
      <HikeImport
        revision={text(source.publication_revision)}
        onStale={refresh}
        onWriteChange={trackRelatedWrite}
        id={id || undefined}
        onDirtyChange={setImportDirty}
        disabled={dirty || busy || relatedWrites > 0 || Boolean(savingScope)}
        refreshingImport={awaitingImportedSnapshot && refreshing}
        onSaved={() => {
          setAwaitingImportedSnapshot(true)
          refresh?.()
        }}
      />
    )
  }
  function specialist(sectionId: string) {
    if (sectionId === 'supplementary') {
      return (
        <EditorSection
          sectionId="supplementary"
          title={messages.hikeEditor.sections.tracking}
          progress="optional"
          nestedDirty={importDirty}
          summary={messages.hikeEditor.recordingsSummary}
        >
          {importControls()}
        </EditorSection>
      )
    }
    if (!id) {
      return null
    }
    switch (sectionId) {
      case 'overnight-stays':
        return (
          <OvernightStaysEditor
            hikeId={id}
            importVersion={overnightImportVersion}
            onWriteChange={trackRelatedWrite}
            onDirtyChange={setOvernightsDirty}
          />
        )
      case 'stage-completion':
        return hikeTemplate || stagesDirty ? (
          <StageCompletionsEditor
            snapshot={stageEditorVersion}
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
          <GalleryEditor
            cover={hikeEditor ? imageControls() : undefined}
            coverSummary={
              hasImage ? messages.hikeWorkflow.coverAvailable : messages.hikeWorkflow.coverMissing
            }
            coverDirty={Boolean(imageEdit)}
            hikeId={id}
            onDirtyChange={setGalleryDirty}
            onWriteChange={trackRelatedWrite}
          />
        )
      case 'achievements':
        return (
          <AchievementsEditor
            hikeId={id}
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
            dirty={Boolean(imageEdit)}
            title={messages.image}
            progress={hasImage ? 'ready' : 'optional'}
            summary={
              resource.kind !== 'hike'
                ? undefined
                : hasImage
                  ? messages.hikeWorkflow.coverAvailable
                  : messages.hikeWorkflow.coverMissing
            }
          >
            {imageControls()}
          </EditorSection>
        )
      case 'geographic-label-translations': {
        const geographicLabelDirty = scopeDirty('geoLabel') || labelDirty || czechLabelDirty
        const fields = (
          <>
            {hikeFields('geoLabel')}
            <FieldConflicts
              state={edits}
              paths={edits.conflicts.filter((path) => ownsField(scopes.geoLabel, path))}
              resolve={edits.resolve}
            />
            {(['sv', 'cs'] as const).map((locale) => (
              <TranslationEditor
                key={locale}
                onSignature={locale === 'sv' ? setSvInput : setCsInput}
                fixedLocale={locale}
                sourceExists={hasGeographicLabel}
                id={id}
                resource={geographicLabelResource}
                source={sourceEnglish}
                saveRef={locale === 'sv' ? swedishGeoSave : czechGeoSave}

                onAvailability={reportGeoAvailability}
                onDirtyChange={locale === 'sv' ? setLabelDirty : setCzechLabelDirty}
                onWriteChange={trackRelatedWrite}
              />
            ))}
          </>
        )
        async function saveLabels(explicit: boolean) {
          if (
            geoSaving ||
            missingGeoSource ||
            busy ||
            savingScope ||
            edits.conflicts.some((path) => ownsField(scopes.geoLabel, path))
          ) {
            return
          }
          setGeoSaving(true)
          setGeoFailed(false)
          try {
            if (labelChanged) {
              const { scoped, snapshot } = sectionSubmission(
                schema,
                scopes.geoLabel,
                savedValue,
                value,
              )
              const acknowledged = await save('geoLabel', scoped, explicit, snapshot)
              if (!acknowledged) {
                setGeoFailed(true)
                return
              }
            }
            const sv = !labelDirty || (await swedishGeoSave.current?.(explicit))
            const cs = !czechLabelDirty || (await czechGeoSave.current?.(explicit))
            setGeoFailed(!sv || !cs)
          } finally {
            setGeoSaving(false)
          }
        }
        return (
          <EditorSection
            sectionId={sectionId}
            title={messages.hikeEditor.geoTranslations}
            nestedDirty={geographicLabelDirty}
            progress={
              !hasGeographicLabel
                ? 'optional'
                : Object.keys(geoAvailability).length < 2
                  ? 'unknown'
                  : geoAvailability.sv && geoAvailability.cs
                    ? 'ready'
                    : 'incomplete'
            }
          >
            <>
              <Stack
                component="form"
                gap={1}
                onKeyDown={saveFormShortcut}
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveLabels(true)
                }}
              >
                <Panel
                  dirty={geographicLabelDirty}
                  title={messages.geographicLabel}
                  icon={Languages}
                >
                  <EditorFieldset disabled={!draftMode && geoSaving} spacing={1}>
                    {fields}
                  </EditorFieldset>
                </Panel>
                <PersistenceControls
                  automatic={draftMode}
                  signature={
                    labelChanged || labelDirty || czechLabelDirty
                      ? JSON.stringify([record(sourceEnglish).geographic_label, svInput, csInput])
                      : ''
                  }
                  pending={geoSaving}
                  blocked={
                    missingGeoSource ||
                    busy ||
                    Boolean(savingScope) ||
                    edits.conflicts.some((path) => ownsField(scopes.geoLabel, path))
                  }
                  reason={missingGeoSource ? messages.hikeEditor.saveGeoSource : undefined}
                  failure={
                    (labelChanged || labelDirty || czechLabelDirty) && geoFailed
                      ? failures.geoLabel || messages.saveFailed
                      : undefined
                  }
                  action={messages.persistence.saveSection.replace(
                    '{section}',
                    messages.hikeEditor.geoTranslations.toLowerCase(),
                  )}
                  submit={!draftMode}
                  onSave={saveLabels}
                />
              </Stack>
            </>
          </EditorSection>
        )
      }
      case 'translations':
        if (!supportsTranslations(resource)) {
          return null
        }
        return (
          <TranslationEditor
            inline={hikeEditor}
            title={hikeEditor ? messages.hikeEditor.hikeTranslations : messages.translations}
            blocked={changes(
              record(savedValue).english ?? null,
              record(value).english ?? null,
            ).some((change) => !resource.excludedTranslationFields?.includes(change.path[0]))}
            publicationIssues={issues.publish}
            onWriteChange={trackRelatedWrite}
            onDirtyChange={setTranslationDirty}
            resource={resource}
            id={id}
            sectionId="translations"
            hikeLocales={resource.kind === 'hike' ? translationLocales : undefined}
            onHikeLocaleSaved={(locale) => {
              setTranslationLocales((current) => [...new Set([...current, locale])])
              // Translation titles and slugs participate in the publication revision.
              refresh?.()
              setIssues((current) => ({
                ...current,
                publish: current.publish.filter(
                  (issue) => !ownsField(['translations.' + locale], issue.path),
                ),
              }))
            }}
            source={record(value).english || null}
          />
        )
      case 'publish': {
        const action = (
          <>
            <Button
              variant="contained"
              disabled={busy || guardChanges}
              onClick={() => {
                void publish()
              }}
            >
              {resource.manualLocales
                ? published
                  ? messages.persistence.unpublish
                  : messages.persistence.publish
                : messages.hikeImport.publish}
            </Button>
            {!hikeEditor && command === 'publish' && (
              <OperationStatus label={messages.persistence.processing} />
            )}
            {!hikeEditor && guardChanges && !busy && (
              <Alert severity="info">{messages.persistence.saveFirst}</Alert>
            )}
            {!hikeEditor && feedbackAt('publish')}
          </>
        )
        return hikeEditor ? (
          <Stack
            id="publish"
            gap={0.5}
            title={guardChanges ? messages.persistence.saveFirst : undefined}
          >
            {action}
          </Stack>
        ) : (
          <EditorSection
            sectionId="publish"
            title={messages.hikeWorkflow.publish}
            summary={
              resource.manualLocales
                ? undefined
                : dirty
                  ? messages.hikeWorkflow.saveBeforePublishing
                  : unfinishedHikeSection(savedValue, translationLocales)
                    ? messages.hikeWorkflow.notPublishable
                    : messages.hikeWorkflow.publishable
            }
          >
            {resource.manualLocales ? <EditorActionRow inline>{action}</EditorActionRow> : action}
          </EditorSection>
        )
      }
      case 'danger': {
        const action = (
          <>
            <Button
              color="error"
              variant="outlined"
              disabled={busy || Boolean(savingScope)}
              onClick={() => {
                void remove()
              }}
            >
              {messages.delete} {resource.kind}
            </Button>
            {!hikeEditor && command === 'delete' && (
              <OperationStatus label={messages.persistence.deleting} />
            )}
            {feedbackAt('delete')}
          </>
        )
        return hikeEditor ? (
          <Stack id="danger" gap={0.5}>
            {action}
          </Stack>
        ) : (
          <EditorSection sectionId="danger" title={messages.editorSections.danger}>
            {composed ? (
              <Stack gap={1}>
                {isRegion && (
                  <Typography color="text.secondary">
                    {messages.entityEditor.regionDeleteHint}
                  </Typography>
                )}
                <EditorActionRow inline>{action}</EditorActionRow>
              </Stack>
            ) : (
              action
            )}
          </EditorSection>
        )
      }
      default:
        return null
    }
  }
  const groups = editorFieldSections(schema, value).map((section) =>
    Object.keys(fieldIssues).some((path) => section.fields.includes(path.split('.')[0])) &&
    section.progress !== 'missing'
      ? { ...section, progress: 'incomplete' as const }
      : section,
  )
  function scopeDirty(scope: HikeFieldScope) {
    return scopes[scope].some(
      (field) =>
        !valuesEqual(fieldAt(value, field.split('.')), fieldAt(savedValue, field.split('.'))),
    )
  }
  const missingFields = groups.flatMap((group) => group.missingFields ?? [])
  function hikeFields(scope: HikeFieldScope) {
    return (
      <HikeFields
        scope={scope}
        schema={schema}
        value={value}
        baseline={savedValue}
        context={{
          schema: schema.title || '',
          value,
          draftStorage: draftMode,
          ongoingUnavailable,
          durationDays: source.duration_days,
          savedStatus: source.status,
          readinessFields: missingFields,
        }}
        references={referencesFor(resource, value)}
        issues={fieldIssues}
        onChange={changeValue}
        onRelationshipChange={(field, next) => {
          void changeHikeRelationship(field, next)
        }}
      />
    )
  }
  function hikeForm(scope: HikeFieldScope, title: string) {
    return renderSave(scope, title, scopes[scope], hikeFields(scope))
  }
  const workspace = hikeWorkspaceSections.map(([sectionId, title]) => {
    const owned = Object.hasOwn(scopes, sectionId) ? scopes[sectionId as HikeFieldScope] : []
    const incomplete = Object.keys(fieldIssues).some((path) => ownsField(owned, path.split('.')))
    const missing = missingFields.some((path) => ownsField(owned, path.split('.')))
    const previous = groups.find((group) => group.id === sectionId)
    return {
      id: sectionId,
      title,
      progress: missing
        ? ('missing' as const)
        : incomplete
          ? ('incomplete' as const)
          : sectionId === 'englishContent'
            ? record(record(value).english).description_markdown
              ? ('ready' as const)
              : ('optional' as const)
            : sectionId === 'journey'
              ? ('ready' as const)
              : (previous?.progress ?? ('optional' as const)),
    }
  })
  const identity = (
    <EntityHeader
      compact={hikeEditor}
      entity={entity}
      draft={!hikeEditor && !isLocation && !published}
      unsaved={!hikeEditor && (dirty || importDirty)}
      persistence={
        id && !hikeEditor && !composed
          ? savingScope || imagePending || relatedWrites > 0 || writing
            ? messages.persistence.saving
            : messages.persistence.saved
          : undefined
      }
      status={!hikeEditor && resource.kind === 'hike' ? source.status : undefined}
      name={
        id
          ? text(
              source.english_title ||
                source.name ||
                source.title ||
                record(source.translation).title ||
                record(source.content).title ||
                source.alt,
            ) || resource.label
          : messages.create + ' ' + resource.kind
      }
    />
  )
  const workspaceHeader = hikeEditor ? (
    <EditorHeading
      identity={identity}
      actionsLabel={messages.hikeEditor.actions}
      badges={
        <>
          <DraftBadge published={published} />
          <UnsavedBadge reserved={!(dirty || importDirty)} />
        </>
      }
      metadata={<LifecycleStatus status={source.status} />}
      actions={
        <>
          {!published && specialist('publish')}
          {specialist('danger')}
        </>
      }
      relationships={<EditorRelationships compact resource={resource.name} saved={source} />}
    />
  ) : composed ? (
    <EditorHeading
      identity={identity}
      metadata={
        pageIdentity ? (
          <PageLocaleIdentity identity={pageIdentity} />
        ) : isLocation && id ? (
          <Typography color="text.secondary">
            {published
              ? messages.entityEditor.publicLocation
              : messages.entityEditor.privateLocation}
          </Typography>
        ) : undefined
      }
      relationships={
        id && !resource.manualLocales ? (
          <EditorRelationships withinHeading resource={resource.name} saved={source} />
        ) : undefined
      }
    />
  ) : undefined
  const editor = (
    <EditorSections
      linked
      sequentialNavigation={hikeEditor || composed}
      disableUnavailableLinks={hikeEditor}
      indicateDirty={hikeEditor || composed}
      initialSection={
        hikeEditor
          ? (hikeSection && hikeSectionAliases[hikeSection]) || hikeSection || 'journey'
          : composed
            ? resource.manualLocales
              ? 'publication'
              : 'englishContent'
            : hikeSection
      }
      aliases={hikeEditor ? hikeSectionAliases : undefined}
      structure={
        hikeEditor
          ? workspace
          : editorStructure(resource, groups, {
              existing: Boolean(id),
              published,
            })
      }
      heading={hikeEditor || composed ? undefined : identity}
    >
      {(orderedGroups) => (
        <>
          {workspaceHeader}
          {!hikeEditor && !composed && (
            <EditorRelationships resource={resource.name} saved={source} />
          )}
          {needsDiscovery && discovery.error && (
            <ReadError message={discovery.error} retry={discovery.refresh} />
          )}
          {hikeEditor && (
            <>
              {workspace.map(({ id: sectionId, title, progress }) => {
                if (!Object.hasOwn(scopes, sectionId)) {
                  return <Fragment key={sectionId}>{specialist(sectionId)}</Fragment>
                }
                const scope = sectionId as HikeFieldScope
                return (
                  <EditorSection
                    key={scope}
                    canFillFromImport={canPopulateHikeSection(
                      sectionId,
                      scopes[scope].filter((name) => {
                        const [key] = name.split('.')
                        return (
                          schema.properties?.[key] &&
                          fieldApplies(schema, key, value, {
                            schema: schema.title ?? '',
                            value,
                          })
                        )
                      }),
                    )}
                    sectionId={scope}
                    title={title}
                    progress={progress}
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
          {!hikeEditor && orderedGroups.length === 0 && renderForm([])}
          {!hikeEditor &&
            orderedGroups.map(({ label, sections }) => (
              <EditorGroup key={label} label={label}>
                {label === 'entityDetails' && renderForm(sections.filter(isFieldSection))}
                {sections
                  .filter((section) => !isFieldSection(section))
                  .map(({ id: sectionId }) => (
                    <Fragment key={sectionId}>{specialist(sectionId)}</Fragment>
                  ))}
              </EditorGroup>
            ))}
        </>
      )}
    </EditorSections>
  )
  return (
    <DraftOwner.Provider value={owner}>
      {hikeEditor ? (
        <EditorWorkspace
          backgroundWritePending={Boolean(
            draftMode && (relatedWrites > 0 || savingScope || geoSaving),
          )}
        >
          {(showPublicationError || showPublicationFeedback || command) && (
            <Box ref={globalFeedback} tabIndex={-1} sx={{ px: { xs: 2, md: 0 }, pb: 2 }}>
              {showPublicationError && (
                <AdminMessage message={messages.hikeWorkflow.notPublishable} severity="error" />
              )}
              {showPublicationFeedback && feedbackAt('publish')}
              {command && (
                <OperationStatus
                  label={
                    command === 'publish'
                      ? messages.persistence.publishing
                      : messages.persistence.deleting
                  }
                />
              )}
            </Box>
          )}
          <HikeDraftEditing.Provider value={Boolean(draftMode)}>{editor}</HikeDraftEditing.Provider>
        </EditorWorkspace>
      ) : composed ? (
        <EditorWorkspace keepSaveDivider>{editor}</EditorWorkspace>
      ) : (
        editor
      )}
    </DraftOwner.Provider>
  )
}
