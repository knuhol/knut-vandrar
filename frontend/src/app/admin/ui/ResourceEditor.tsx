'use client'

import { Fragment, useCallback, useEffect, useState } from 'react'
import { Alert, Button, Stack, TextField } from '@mui/material'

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
import { editorStructure, editorFieldSections, isFieldSection } from '@/admin/editorStructure'
import { saveFormShortcut } from '@/admin/shortcuts'
import {
  hikeTranslationLocales,
  initialHikeSection,
  unfinishedHikeSection,
} from '@/admin/hikeWorkflow'
import { resourceIdentity } from '@/admin/entities'
import { adminHref, isHikeChild, hikeSectionHref } from '@/admin/routes'
import messages from '@/admin/messages/en.json'
import { api } from '@/admin/client'
import { prepareDraft, prepareWrite } from '@/admin/fieldConditions'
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

// Keep edits made since a read or save began when adopting the new server baseline.
function retainEdits(current: Json, previous: Json, persisted: Json): Json {
  if (valuesEqual(current, previous)) {
    return persisted
  }
  const edits = Object.entries(record(current)).filter(
    ([key, field]) => !valuesEqual(field, record(previous)[key]),
  )
  return { ...record(persisted), ...Object.fromEntries(edits) }
}

async function readOngoingHike(signal: AbortSignal) {
  return record(await api('settings/mapshare/discovery', 'GET', undefined, signal)).ongoing === true
}

export function ResourceEditor({ resource, recordId, hikeId, onDirtyChange }: EditorProps) {
  const id = recordId === 'new' ? '' : recordId
  const { name } = resource
  const read = useCallback(
    async (signal: AbortSignal) => {
      const saved = record(await api(`${name}/${id}?locale=en`, 'GET', undefined, signal))
      const owner = text(saved.hike_id)
      if (!signal.aborted && isHikeChild(name) && owner && owner !== hikeId) {
        window.location.replace(adminHref('hikes', owner, name, id) + window.location.hash)
        throw new Error(messages.loadFailed)
      }
      return saved
    },
    [name, id, hikeId],
  )
  if (!id && resource.kind === 'hike') {
    return (
      <>
        <EntityHeader entity="hike" name={messages.create + ' ' + resource.kind} />
        <HikeImport
          onSaved={(nextId) => {
            window.location.replace(adminHref(resource.name, nextId))
          }}
        />
      </>
    )
  }
  const props = { resource, id, hikeId, onDirtyChange }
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
  refreshing = false,
}: Omit<EditorProps, 'recordId'> & {
  saved: Json
  id: string
  refresh?: () => void
  refreshing?: boolean
}) {
  const [source, setSource] = useState(() => record(saved))
  const needsDiscovery = resource.kind === 'hike' && source.status !== 'ongoing'
  const discovery = useEditorRead(needsDiscovery ? readOngoingHike : undefined)
  const ongoingUnavailable = needsDiscovery && (discovery.data ?? true)
  const entity = resourceIdentity(resource.name, source.kind)
  const [published, setPublished] = useState(source.published !== false)
  const [translationLocales, setTranslationLocales] = useState(() =>
    hikeTranslationLocales(source.available_translations),
  )
  const [hasManagedOvernights, setHasManagedOvernights] = useState(
    source.overnight_stays_recorded === true,
  )
  const schema = editorSchema(resource, hasManagedOvernights)
  const [value, setValue] = useState<Json>(() =>
    id ? writeValue(schema, saved) : initialValue(schema),
  )
  const [savedValue, setSavedValue] = useState(value)
  const hikeSection = resource.kind === 'hike' ? initialHikeSection(savedValue, saved) : undefined
  const [galleryDirty, setGalleryDirty] = useState(false)
  const [achievementsDirty, setAchievementsDirty] = useState(false)
  const [overnightsDirty, setOvernightsDirty] = useState(false)
  const [stagesDirty, setStagesDirty] = useState(false)
  const [stageEditorVersion, setStageEditorVersion] = useState(0)
  const dirty =
    !valuesEqual(value, savedValue) ||
    galleryDirty ||
    achievementsDirty ||
    overnightsDirty ||
    stagesDirty
  // Multiple related rows can save independently. Protect writes without labelling reads as edits.
  const [relatedWrites, setRelatedWrites] = useState(0)
  const trackRelatedWrite = useCallback((started: boolean) => {
    setRelatedWrites((count) => count + (started ? 1 : -1))
  }, [])
  const guardChanges = dirty || relatedWrites > 0
  const [imageVersion, setImageVersion] = useState(Date.now)
  const [hasImage, setHasImage] = useState(
    resource.kind === 'hike' ? Boolean(source.cover_image_url) : Boolean(source.logo_url),
  )
  const [failedCoverPreview, setFailedCoverPreview] = useState<number>()
  const [hasGeographicLabel, setHasGeographicLabel] = useState(source.has_geographic_label === true)
  const [writing, setWriting] = useState(false)
  const busy = writing || refreshing
  const { feedback, show: setMessage } = useAdminFeedback()
  const {
    status: hikeStatus,
    location_id: hikeLocation,
    track_collection_id: hikeTemplate,
  } = record(savedValue)
  // A new server snapshot updates the baseline without replacing mounted form controls.
  const [previousSnapshot, setPreviousSnapshot] = useState(saved)
  if (saved !== previousSnapshot) {
    setPreviousSnapshot(saved)
    const next = record(saved)
    const managed = next.overnight_stays_recorded === true
    const baseline = writeValue(editorSchema(resource, managed), next)
    setSource(next)
    setValue(retainEdits(value, savedValue, baseline))
    setSavedValue(baseline)
    setHasManagedOvernights(managed)
    setHasGeographicLabel(next.has_geographic_label === true)
    setPublished(next.published !== false)
    setTranslationLocales(hikeTranslationLocales(next.available_translations))
    setHasImage(resource.kind === 'hike' ? Boolean(next.cover_image_url) : Boolean(next.logo_url))
  }
  const templateEditable = hikeStatus !== 'ongoing'
  useEffect(() => {
    onDirtyChange(guardChanges)
    return () => {
      onDirtyChange(false)
    }
  }, [guardChanges, onDirtyChange])

  async function save(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) {
      return
    }
    const submitted = prepareWrite(schema, value)
    setWriting(true)
    setMessage('')
    try {
      const data = record(submitted)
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
          !window.confirm(
            messages.confirmCompletion
              .replace('{time}', finish)
              .replace('{points}', text(preview.retained_points)),
          )
        ) {
          return
        }
      }
      const saved = record(
        await api(`${resource.name}${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', submitted || {}),
      )
      if (!id) {
        onDirtyChange(false)
        window.location.replace(adminHref(resource.name, text(saved.id)))
        return
      }
      if (hikeId && isHikeChild(resource.name) && saved.hike_id && saved.hike_id !== hikeId) {
        onDirtyChange(false)
        window.location.replace(adminHref('hikes', text(saved.hike_id), resource.name, id))
        return
      }
      setSource(saved)
      setPublished(saved.published !== false)
      setHasGeographicLabel(saved.has_geographic_label === true)
      setHasManagedOvernights(saved.overnight_stays_recorded === true)
      const next = record(submitted)
      const previous = record(savedValue)
      if (
        resource.stageCompletions &&
        stageRouteFields.some((field) => next[field] !== previous[field])
      ) {
        setStagesDirty(false)
        setStageEditorVersion((version) => version + 1)
      }
      const persisted = resource.kind === 'hike' ? writeValue(schema, saved) : submitted
      setValue((current) => retainEdits(current, value, persisted))
      setSavedValue(persisted)
      setMessage(messages.savedNoTranslationsWereQueued, 'save', 'success')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.saveFailed, 'save')
    } finally {
      setWriting(false)
    }
  }
  async function publish() {
    if (!window.confirm(messages.hikeWorkflow.confirmPublish)) {
      return
    }
    setWriting(true)
    try {
      await api(`hike-imports/${id}/publish`, 'POST')
      setPublished(true)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.saveFailed, 'publish')
    } finally {
      setWriting(false)
    }
  }

  async function remove() {
    if (!window.confirm(messages.permanentlyDeleteThisRecordRelatedContent)) {
      return
    }
    setWriting(true)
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
      setWriting(false)
    }
  }
  async function image(file?: File) {
    if (file && file.size > (resource.imageMaxBytes || 0)) {
      setMessage(messages[resource.imageLimitMessage || 'fileTooLarge'], 'image')
      return
    }
    if (!file && !window.confirm(messages.removeThisImage)) {
      return
    }
    setWriting(true)
    setMessage('')
    try {
      await api(`${resource.name}/${id}/${resource.image || ''}`, file ? 'PUT' : 'DELETE', file)
      setHasImage(Boolean(file))
      setImageVersion(Date.now())
      setMessage(file ? messages.imageUploaded : messages.imageRemoved, 'image', 'success')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.imageOperationFailed, 'image')
    } finally {
      setWriting(false)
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
  function renderForm(fieldSections: ReturnType<typeof editorFieldSections>) {
    return (
      <Stack
        component="form"
        onKeyDown={saveFormShortcut}
        spacing={3}
        onSubmit={(event) => {
          void save(event)
        }}
      >
        {resource.manualLocales && <Alert severity="info">{messages.pagesHelp}</Alert>}
        <Fields
          schema={schema}
          sections={fieldSections}
          references={referencesFor(resource, value, id)}
          value={value}
          context={{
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
          onChange={(next) => {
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
          }}
        />
        <Button type="submit" disabled={busy}>
          {busy ? messages.working : messages.save}
        </Button>
        {feedbackAt('save')}
      </Stack>
    )
  }

  function specialist(sectionId: string) {
    if (sectionId === 'supplementary') {
      return (
        <EditorSection
          sectionId="supplementary"
          title={messages.hikeWorkflow.supplementary}
          progress="optional"
          summary={
            templateEditable ? messages.hikeWorkflow.allSources : messages.hikeWorkflow.recordedOnly
          }
        >
          <HikeImport
            key={JSON.stringify([id, hikeStatus, hikeLocation, hikeTemplate])}
            savedLocationId={text(hikeLocation)}
            id={id || undefined}
            planningAllowed={templateEditable}
            hasTemplate={Boolean(hikeTemplate)}
            locationEditable={hikeStatus === 'planned'}
            firstAssignment={hikeStatus === 'completed' && !hikeTemplate}
            disabled={guardChanges || busy}
            onSaved={() => refresh?.()}
          />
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
            onDirtyChange={setOvernightsDirty}
            onRecorded={() => {
              setHasManagedOvernights(true)
            }}
          />
        )
      case 'stage-completion':
        return hikeTemplate ? (
          <StageCompletionsEditor
            key={stageEditorVersion}
            snapshot={saved}
            path={`${resource.name}/${id}/stages`}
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
            <Stack spacing={2}>
              {hasImage && failedCoverPreview !== imageVersion && (
                <ImagePreview
                  src={`/api/admin/backend/${resource.name}/${id}/${resource.image}?preview=${String(imageVersion)}`}
                  alt={messages.imagePreview}
                  width={1920}
                  height={1080}
                  onError={() => {
                    if (resource.kind === 'hike') {
                      setFailedCoverPreview(imageVersion)
                    } else {
                      setHasImage(false)
                    }
                  }}
                />
              )}
              <TextField
                type="file"
                slotProps={{ htmlInput: { accept: 'image/jpeg,image/png,image/webp' } }}
                disabled={busy}
                onChange={(event) => {
                  const input = event.target as HTMLInputElement
                  const file = input.files?.[0]
                  if (file) {
                    void image(file)
                    input.value = ''
                  }
                }}
              />
              {hasImage && (
                <Button
                  variant="outlined"
                  disabled={busy}
                  onClick={() => {
                    void image()
                  }}
                >
                  {messages.removeImage}
                </Button>
              )}
              {feedbackAt('image')}
            </Stack>
          </EditorSection>
        )
      case 'translations':
        if (!supportsTranslations(resource)) {
          return null
        }
        return (
          <TranslationEditor
            blocked={guardChanges}
            resource={resource}
            id={id}
            sectionId="translations"
            hikeLocales={resource.kind === 'hike' ? translationLocales : undefined}
            onHikeLocaleSaved={(locale) => {
              setTranslationLocales((current) => [...new Set([...current, locale])])
            }}
            source={record(value).english || null}
          />
        )
      case 'geographic-label-translations':
        return (
          <TranslationEditor
            blocked={guardChanges}
            resource={geographicLabelResource}
            id={id}
            source={record(value).english}
            sectionId="geographic-label-translations"
            title={messages.geographicLabelTranslations}
          />
        )
      case 'publish':
        return (
          <EditorSection
            sectionId="publish"
            title={messages.hikeWorkflow.publish}
            summary={
              dirty
                ? messages.hikeWorkflow.saveBeforePublishing
                : unfinishedHikeSection(savedValue, translationLocales)
                  ? messages.hikeWorkflow.notPublishable
                  : messages.hikeWorkflow.publishable
            }
          >
            <Button
              disabled={busy || guardChanges}
              onClick={() => {
                void publish()
              }}
            >
              {messages.hikeImport.publish}
            </Button>
            {feedbackAt('publish')}
          </EditorSection>
        )
      case 'danger':
        return (
          <EditorSection sectionId="danger" title={messages.editorSections.danger}>
            <Button
              color="error"
              variant="outlined"
              disabled={busy}
              onClick={() => {
                void remove()
              }}
            >
              {messages.delete}
              {resource.kind}
            </Button>
            {feedbackAt('delete')}
          </EditorSection>
        )
      default:
        return null
    }
  }
  const groups = editorFieldSections(schema, value)
  return (
    <EditorSections
      linked
      initialSection={hikeSection}
      structure={editorStructure(resource, groups, {
        existing: Boolean(id),
        published,
        hasGeographicLabel,
      })}
      heading={
        <EntityHeader
          entity={entity}
          draft={!published}
          unsaved={dirty}
          status={resource.kind === 'hike' ? source.status : undefined}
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
      }
    >
      {(orderedGroups) => (
        <>
          <EditorRelationships resource={resource.name} saved={source} />
          {needsDiscovery && discovery.error && (
            <ReadError message={discovery.error} retry={discovery.refresh} />
          )}
          {orderedGroups.length === 0 && renderForm([])}
          {orderedGroups.map(({ label, sections }) => (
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
}
