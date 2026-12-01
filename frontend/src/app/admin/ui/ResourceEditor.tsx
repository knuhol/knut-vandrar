'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, Stack, TextField, Typography } from '@mui/material'

import { HikeImport } from './HikeImport'
import { OvernightStaysEditor } from './OvernightStaysEditor'
import { StageCompletionsEditor } from './StageCompletionsEditor'
import { GalleryEditor } from './GalleryEditor'
import { AchievementsEditor } from './AchievementsEditor'
import { useAdminFeedback } from './useAdminFeedback'
import { AdminMessage } from './AdminMessage'
import { ImagePreview } from './ImagePreview'
import { DraftBadge } from './DraftBadge'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { Fields } from './Fields'
import { TranslationEditor } from './Translations'
import { EntityIcon } from './EntityList/DirectoryParts'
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

interface EditorData {
  saved: Json
  ongoingUnavailable: boolean
}

export function ResourceEditor({ resource, recordId, hikeId, onDirtyChange }: EditorProps) {
  const [data, setData] = useState<EditorData>()
  const [error, setError] = useState('')
  const id = recordId === 'new' ? '' : recordId
  useEffect(() => {
    if (!id) {
      return
    }
    let active = true
    async function load() {
      try {
        const saved = await api(`${resource.name}/${id}?locale=en`)
        const owner = text(record(saved).hike_id)
        if (active && isHikeChild(resource.name) && owner && owner !== hikeId) {
          window.location.replace(
            adminHref('hikes', owner, resource.name, id) + window.location.hash,
          )
          return
        }
        const discovery =
          resource.kind === 'hike' && record(saved).status !== 'ongoing'
            ? await api('settings/mapshare/discovery')
            : null
        if (active) {
          setData({ saved, ongoingUnavailable: record(discovery).ongoing === true })
        }
      } catch (error_) {
        if (active) {
          setError(error_ instanceof Error ? error_.message : messages.loadFailed)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [id, resource, hikeId])

  const back = (
    <Button
      variant="outlined"
      href={
        hikeId && isHikeChild(resource.name)
          ? hikeSectionHref(hikeId, resource.name)
          : adminHref(resource.name)
      }
    >
      {hikeId && isHikeChild(resource.name)
        ? resource.name === 'photos'
          ? messages.directories.backToGallery
          : messages.directories.backToAchievements
        : messages.backToList}
    </Button>
  )
  if (id && !data) {
    return (
      <>
        {back}
        {error ? (
          <AdminMessage severity="error" message={error} />
        ) : (
          <Typography>{messages.loading}</Typography>
        )}
      </>
    )
  }
  if (!id && resource.kind === 'hike') {
    return (
      <>
        {back}
        <HikeImport
          onSaved={(nextId) => {
            window.location.replace(adminHref(resource.name, nextId))
          }}
        />
      </>
    )
  }
  return (
    <Editor
      resource={resource}
      id={id}
      hikeId={hikeId}
      onDirtyChange={onDirtyChange}
      saved={data?.saved ?? null}
      ongoingUnavailable={data?.ongoingUnavailable ?? false}
      back={back}
    />
  )
}

function Editor({
  resource,
  id,
  onDirtyChange,
  saved,
  hikeId,
  ongoingUnavailable,
  back,
}: Omit<EditorProps, 'recordId'> & EditorData & { id: string; back: React.ReactNode }) {
  const source = record(saved)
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
  const [imageVersion, setImageVersion] = useState(Date.now)
  const [hasImage, setHasImage] = useState(
    resource.kind === 'hike' ? Boolean(source.cover_image_url) : Boolean(id && resource.image),
  )
  const [failedCoverPreview, setFailedCoverPreview] = useState<number>()
  const [hasGeographicLabel, setHasGeographicLabel] = useState(source.has_geographic_label === true)
  const [busy, setBusy] = useState(false)
  const { feedback, show: setMessage } = useAdminFeedback()
  const {
    status: hikeStatus,
    location_id: hikeLocation,
    track_collection_id: hikeTemplate,
  } = record(savedValue)
  const templateEditable = hikeStatus !== 'ongoing'
  useEffect(() => {
    onDirtyChange(dirty)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange])

  async function save(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitted = prepareWrite(schema, value)
    setBusy(true)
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
      setValue(persisted)
      setSavedValue(persisted)
      setMessage(messages.savedNoTranslationsWereQueued, 'save', 'success')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.saveFailed, 'save')
    } finally {
      setBusy(false)
    }
  }
  async function publish() {
    if (!window.confirm(messages.hikeWorkflow.confirmPublish)) {
      return
    }
    setBusy(true)
    try {
      await api(`hike-imports/${id}/publish`, 'POST')
      setPublished(true)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.saveFailed, 'publish')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm(messages.permanentlyDeleteThisRecordRelatedContent)) {
      return
    }
    setBusy(true)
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
      setBusy(false)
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
    setBusy(true)
    setMessage('')
    try {
      await api(`${resource.name}/${id}/${resource.image || ''}`, file ? 'PUT' : 'DELETE', file)
      setHasImage(Boolean(file))
      setImageVersion(Date.now())
      setMessage(file ? messages.imageUploaded : messages.imageRemoved, 'image', 'success')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.imageOperationFailed, 'image')
    } finally {
      setBusy(false)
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
  return (
    <EditorSections
      key={`${resource.name}-${id}`}
      linked
      numbered={resource.kind === 'hike'}
      initialSection={hikeSection}
    >
      <Stack direction="row" spacing={2} alignItems="center">
        {back}
        {!published && <DraftBadge />}
        <Typography
          variant="h5"
          component="h1"
          sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
        >
          {entity && <EntityIcon entity={entity} size={22} />}
          {id ? messages.edit : messages.create} {resource.kind}
          {dirty ? messages.unsaved : ''}
        </Typography>
      </Stack>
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
          key={`${resource.name}-${id}`}
          schema={schema}
          references={referencesFor(resource, value, id)}
          value={value}
          context={{ schema: schema.title || '', value, ongoingUnavailable }}
          baseline={savedValue}
          label={resource.label}
          onChange={(next) => {
            const draft = record(next)
            if (
              record(value).status === 'ongoing' &&
              draft.status === 'completed' &&
              !draft.actual_end_at
            ) {
              setValue(prepareDraft(schema, { ...draft, actual_end_at: new Date().toISOString() }))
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
      {resource.kind === 'hike' && (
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
            disabled={dirty || busy}
            onSaved={() => {
              window.location.reload()
            }}
          />
        </EditorSection>
      )}
      {id && (
        <>
          {resource.overnightStays && (
            <OvernightStaysEditor
              hikeId={id}
              onDirtyChange={setOvernightsDirty}
              onRecorded={() => {
                setHasManagedOvernights(true)
              }}
            />
          )}
          {resource.stageCompletions && hikeTemplate && (
            <StageCompletionsEditor
              key={stageEditorVersion}
              path={`${resource.name}/${id}/stages`}
              onDirtyChange={setStagesDirty}
            />
          )}
          {resource.gallery && (
            <GalleryEditor key={`gallery-${id}`} hikeId={id} onDirtyChange={setGalleryDirty} />
          )}
          {resource.achievements && (
            <AchievementsEditor
              key={`achievements-${id}`}
              hikeId={id}
              onDirtyChange={setAchievementsDirty}
            />
          )}
          {resource.image && (
            <EditorSection
              sectionId="image"
              title={messages.image}
              progress={hasImage ? 'ready' : 'optional'}
              summary={
                hasImage ? messages.hikeWorkflow.coverAvailable : messages.hikeWorkflow.coverMissing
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
          )}
          {supportsTranslations(resource) &&
            (dirty ? (
              resource.kind === 'hike' ? (
                <EditorSection sectionId="translations" title={messages.translations}>
                  <Alert severity="info">{messages.saveBeforeTranslations}</Alert>
                </EditorSection>
              ) : (
                <Alert severity="info">{messages.saveBeforeTranslations}</Alert>
              )
            ) : (
              <TranslationEditor
                key={`${resource.name}-${id}`}
                resource={resource}
                id={id}
                sectionId="translations"
                hikeLocales={resource.kind === 'hike' ? translationLocales : undefined}
                onHikeLocaleSaved={(locale) => {
                  setTranslationLocales((current) => [...new Set([...current, locale])])
                }}
                source={record(value).english || null}
              />
            ))}
          {resource.kind === 'hike' && !dirty && hasGeographicLabel && (
            <TranslationEditor
              key={`geographic-label-${id}`}
              resource={geographicLabelResource}
              id={id}
              source={record(value).english}
              sectionId="geographic-label-translations"
              title={messages.geographicLabelTranslations}
            />
          )}
          {resource.kind === 'hike' && !published && (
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
                disabled={busy || dirty}
                onClick={() => {
                  void publish()
                }}
              >
                {messages.hikeImport.publish}
              </Button>
              {feedbackAt('publish')}
            </EditorSection>
          )}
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
        </>
      )}
    </EditorSections>
  )
}
