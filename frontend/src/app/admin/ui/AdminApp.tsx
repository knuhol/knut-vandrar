'use client'

import { useEffect, useState } from 'react'
import { Refine, useList } from '@refinedev/core'
import {
  Alert,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Container,
  Stack,
  TextField,
  Typography,
} from '@mui/material'

import { DiscoveryControl } from './DiscoveryControl'
import { HikeImport } from './HikeImport'
import { MapShareSettings } from './MapShareSettings'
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
import { TrackCollections } from './TrackCollections'
import { TranslationEditor, TranslationRequest } from './Translations'
import {
  hikeTranslationLocales,
  initialHikeSection,
  unfinishedHikeSection,
} from '@/admin/hikeWorkflow'
import messages from '@/admin/messages/en.json'
import { api, dataProvider } from '@/admin/client'
import { prepareDraft, prepareWrite } from '@/admin/fieldConditions'
import {
  text,
  initialValue,
  geographicLabelResource,
  record,
  resources,
  referencesFor,
  editorSchema,
  supportsTranslations,
  title,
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

function Content() {
  const [resource, setResource] = useState(resources[0])
  const [section, setSection] = useState('content')
  const [mapShareSettingsVersion, setMapShareSettingsVersion] = useState(0)
  const [page, setPage] = useState(1)
  const [published, setPublished] = useState(true)
  const [translationLocales, setTranslationLocales] = useState<string[]>([])
  const [hikeSection, setHikeSection] = useState<string>()
  const [ongoingUnavailable, setOngoingUnavailable] = useState(false)
  const [editing, setEditing] = useState(false)
  const [id, setId] = useState('')
  const [value, setValue] = useState<Json>(null)
  const [savedValue, setSavedValue] = useState<Json>(null)
  const [galleryDirty, setGalleryDirty] = useState(false)
  const [achievementsDirty, setAchievementsDirty] = useState(false)
  const [overnightsDirty, setOvernightsDirty] = useState(false)
  const [stagesDirty, setStagesDirty] = useState(false)
  const [stageEditorVersion, setStageEditorVersion] = useState(0)
  const [hikeImportVersion, setHikeImportVersion] = useState(0)
  const [hasManagedOvernights, setHasManagedOvernights] = useState(false)
  const dirty =
    editing &&
    (!valuesEqual(value, savedValue) ||
      galleryDirty ||
      achievementsDirty ||
      overnightsDirty ||
      stagesDirty)
  const [imageVersion, setImageVersion] = useState(0)
  const [hasImage, setHasImage] = useState(false)
  const [failedCoverPreview, setFailedCoverPreview] = useState<number>()
  const [hasGeographicLabel, setHasGeographicLabel] = useState(false)
  const [busy, setBusy] = useState(false)
  const { feedback, show: setMessage } = useAdminFeedback()
  const { result, query } = useList({
    resource: resource.name,
    pagination: { currentPage: page, pageSize: 10 },
  })
  const schema = editorSchema(resource, hasManagedOvernights)
  const {
    status: hikeStatus,
    location_id: hikeLocation,
    track_collection_id: hikeTemplate,
  } = record(savedValue)
  const templateEditable = hikeStatus !== 'ongoing'
  useEffect(() => {
    function prevent(event: BeforeUnloadEvent) {
      if (dirty) {
        event.preventDefault()
      }
    }
    window.addEventListener('beforeunload', prevent)
    return () => {
      window.removeEventListener('beforeunload', prevent)
    }
  }, [dirty])
  function canLeave() {
    return !dirty || window.confirm(messages.discardUnsavedChanges)
  }
  function switchResource(next: Resource) {
    setAchievementsDirty(false)
    setGalleryDirty(false)
    setOvernightsDirty(false)
    setStagesDirty(false)
    setHasManagedOvernights(false)
    setResource(next)
    setEditing(false)
    setPage(1)
    setMessage('')
  }
  async function open(nextId: string) {
    setBusy(true)
    setMessage('')
    try {
      const saved = nextId ? await api(`${resource.name}/${nextId}?locale=en`) : null
      if (nextId && resource.kind === 'hike' && record(saved).status !== 'ongoing') {
        const discovery = record(await api('settings/mapshare/discovery'))
        setOngoingUnavailable(discovery.ongoing === true)
      } else {
        setOngoingUnavailable(false)
      }
      const managed = record(saved).overnight_stays_recorded === true
      const nextSchema = editorSchema(resource, managed)
      const loaded = nextId
        ? writeValue(nextSchema, saved)
        : resource.kind === 'hike'
          ? null
          : initialValue(nextSchema)
      setTranslationLocales(hikeTranslationLocales(record(saved).available_translations))
      setHasManagedOvernights(managed)
      setOvernightsDirty(false)
      setStagesDirty(false)
      setAchievementsDirty(false)
      setGalleryDirty(false)
      setValue(loaded)
      setSavedValue(loaded)
      setPublished(record(saved).published !== false)
      setHikeSection(resource.kind === 'hike' ? initialHikeSection(loaded, saved) : undefined)
      setHasImage(
        resource.kind === 'hike'
          ? Boolean(record(saved).cover_image_url)
          : Boolean(nextId && resource.image),
      )
      setHasGeographicLabel(record(saved).has_geographic_label === true)
      setImageVersion(Date.now())
      setId(nextId)
      setEditing(true)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.loadFailed, `open:${nextId}`)
    } finally {
      setBusy(false)
    }
  }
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
      setId(text(saved.id))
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
      await query.refetch()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.saveFailed, 'save')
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
      setEditing(false)
      await query.refetch()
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
  async function logout() {
    if (!canLeave()) {
      return
    }
    try {
      const response = await fetch('/api/admin/auth', { method: 'DELETE' })
      if (!response.ok) {
        throw new Error(messages.couldNotSignOut)
      }
      window.location.assign('/admin')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.couldNotSignOut, 'logout')
    }
  }
  function feedbackAt(target: string) {
    return feedback.message && feedback.target === target ? (
      <AdminMessage message={feedback.message} severity={feedback.severity} />
    ) : null
  }
  return (
    <Container maxWidth="lg">
      <Stack spacing={3} sx={{ py: { xs: 2, sm: 4 } }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
          <Typography variant="h4" component="h1">
            {messages.knutVandrar}
          </Typography>
          <Button
            variant="outlined"
            onClick={() => {
              void logout()
            }}
          >
            {messages.signOut}
          </Button>
        </Stack>
        {feedbackAt('logout')}
        <MapShareSettings
          onSaved={() => {
            setMapShareSettingsVersion((version) => version + 1)
          }}
        />
        <Stack
          component="nav"
          aria-label={messages.adminSections}
          direction="row"
          spacing={1}
          sx={{ flexWrap: 'wrap', gap: 1 }}
        >
          {resources.map((item) => (
            <Button
              key={item.name}
              variant={
                section === 'content' && item.name === resource.name ? 'contained' : 'outlined'
              }
              onClick={() => {
                if (canLeave()) {
                  switchResource(item)
                  setSection('content')
                }
              }}
            >
              {item.label}
            </Button>
          ))}
          <Button
            variant={section === 'track-collections' ? 'contained' : 'outlined'}
            onClick={() => {
              if (canLeave()) {
                setEditing(false)
                setSection('track-collections')
              }
            }}
          >
            {messages.trackCollections.title}
          </Button>
          <Button
            variant={section === 'translations' ? 'contained' : 'outlined'}
            onClick={() => {
              if (canLeave()) {
                setSection('translations')
                setEditing(false)
              }
            }}
          >
            {messages.translationRequests}
          </Button>
        </Stack>
        {section === 'track-collections' ? (
          <TrackCollections />
        ) : section === 'translations' ? (
          <TranslationRequest />
        ) : editing ? (
          resource.kind === 'hike' && !id ? (
            <Stack spacing={2}>
              <Button
                onClick={() => {
                  setEditing(false)
                }}
              >
                {messages.backToList}
              </Button>
              <HikeImport
                onSaved={async (nextId) => {
                  await open(nextId)
                  await query.refetch()
                }}
              />
            </Stack>
          ) : (
            <EditorSections
              key={`${resource.name}-${id}`}
              numbered={resource.kind === 'hike'}
              initialSection={hikeSection}
            >
              <Stack direction="row" spacing={2} alignItems="center">
                <Button
                  variant="outlined"
                  onClick={() => {
                    if (canLeave()) {
                      setEditing(false)
                    }
                  }}
                >
                  {messages.backToList}
                </Button>
                {!published && <DraftBadge />}
                <Typography variant="h5" component="h2">
                  {id ? messages.edit : messages.create} {resource.kind}
                  {dirty ? messages.unsaved : ''}
                </Typography>
              </Stack>
              <Stack
                component="form"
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
                      setValue(
                        prepareDraft(schema, { ...draft, actual_end_at: new Date().toISOString() }),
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
              {resource.kind === 'hike' && (
                <EditorSection
                  title={messages.hikeWorkflow.supplementary}
                  progress="optional"
                  summary={
                    templateEditable
                      ? messages.hikeWorkflow.allSources
                      : messages.hikeWorkflow.recordedOnly
                  }
                >
                  <HikeImport
                    key={JSON.stringify([
                      id,
                      hikeStatus,
                      hikeLocation,
                      hikeTemplate,
                      hikeImportVersion,
                    ])}
                    savedLocationId={text(hikeLocation)}
                    id={id || undefined}
                    planningAllowed={templateEditable}
                    hasTemplate={Boolean(hikeTemplate)}
                    locationEditable={hikeStatus === 'planned'}
                    firstAssignment={hikeStatus === 'completed' && !hikeTemplate}
                    disabled={dirty || busy}
                    onSaved={async (nextId) => {
                      await open(nextId)
                      setHikeImportVersion((version) => version + 1)
                      await query.refetch()
                    }}
                  />
                </EditorSection>
              )}
              {id && (
                <>
                  {resource.overnightStays && (
                    <OvernightStaysEditor
                      key={JSON.stringify([id, hikeImportVersion])}
                      hikeId={id}
                      onDirtyChange={setOvernightsDirty}
                      onRecorded={() => {
                        setHasManagedOvernights(true)
                      }}
                    />
                  )}
                  {resource.stageCompletions && hikeTemplate && (
                    <StageCompletionsEditor
                      key={JSON.stringify([id, stageEditorVersion, hikeImportVersion])}
                      path={`${resource.name}/${id}/stages`}
                      onDirtyChange={setStagesDirty}
                    />
                  )}
                  {resource.gallery && (
                    <GalleryEditor
                      key={`gallery-${id}`}
                      hikeId={id}
                      onDirtyChange={setGalleryDirty}
                    />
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
                      title={messages.image}
                      progress={hasImage ? 'ready' : 'optional'}
                      summary={
                        hasImage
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
                        sectionId={resource.kind === 'hike' ? 'translations' : undefined}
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
                          if (!window.confirm(messages.hikeWorkflow.confirmPublish)) {
                            return
                          }
                          setBusy(true)
                          void api(`hike-imports/${id}/publish`, 'POST')
                            .then(async () => {
                              setPublished(true)
                              return query.refetch()
                            })
                            .catch((error: Error) => {
                              setMessage(error.message, 'publish')
                            })
                            .finally(() => {
                              setBusy(false)
                            })
                        }}
                      >
                        {messages.hikeImport.publish}
                      </Button>
                      {feedbackAt('publish')}
                    </EditorSection>
                  )}
                  <EditorSection title={messages.editorSections.danger}>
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
        ) : (
          <>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="h5" component="h2">
                {resource.label}
              </Typography>
              <Button
                disabled={busy || Boolean(resource.uploadOnly)}
                onClick={() => {
                  void open('')
                }}
              >
                {messages.create}
              </Button>
            </Stack>
            {resource.kind === 'hike' && (
              <DiscoveryControl settingsVersion={mapShareSettingsVersion} />
            )}
            {feedbackAt('open:')}
            {query.isLoading && <Typography>{messages.loading}</Typography>}
            {query.error && <AdminMessage message={query.error.message} severity="error" />}
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                gap: 2,
              }}
            >
              {result.data.map((row) => (
                <Card key={text(row.id)} variant="outlined">
                  <CardContent>
                    {row.published === false && (
                      <Box sx={{ mb: 1 }}>
                        <DraftBadge />
                      </Box>
                    )}
                    <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>
                      {title(row as Json)}
                    </Typography>
                    {row.published !== false && (
                      <Typography variant="body2">
                        {resource.manualLocales
                          ? messages.published
                          : text(row.status || resource.kind)}
                      </Typography>
                    )}
                    <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>
                      {text(row.id)}
                    </Typography>
                  </CardContent>
                  <CardActions>
                    <Button
                      disabled={busy}
                      onClick={() => {
                        void open(text(row.id))
                      }}
                    >
                      {messages.edit}
                    </Button>
                  </CardActions>
                  {feedbackAt(`open:${text(row.id)}`)}
                </Card>
              ))}
            </Box>
            {!query.isLoading && result.total === 0 && (
              <Typography>{messages.noRecordsYet}</Typography>
            )}
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }} alignItems="center">
              <Button
                variant="outlined"
                disabled={page === 1}
                onClick={() => {
                  setPage(page - 1)
                }}
              >
                {messages.previous}
              </Button>
              <Typography>
                {messages.page}
                {page}
                {messages.separator}
                {result.total}
                {messages.records}
              </Typography>
              <Button
                variant="outlined"
                disabled={page * 10 >= (result.total || 0)}
                onClick={() => {
                  setPage(page + 1)
                }}
              >
                {messages.next}
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    </Container>
  )
}

export function AdminApp() {
  return (
    <Refine
      dataProvider={dataProvider}
      resources={resources.map((item) => ({ name: item.name }))}
      options={{ disableTelemetry: true }}
    >
      <Content />
    </Refine>
  )
}
