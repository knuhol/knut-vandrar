'use client'

import {
  useImperativeHandle,
  useContext,
  useCallback,
  useState,
  useRef,
  useEffect,
  useEffectEvent,
  useId,
} from 'react'
import {
  Alert,
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { Languages } from 'lucide-react'
import { EditorFieldset } from './EditorFieldset'
import { HikeAutomationIndicator } from './HikeAutomationIndicator'
import { DraftOwner, draftPath, OperationStatus, PersistenceControls } from './PersistenceControls'

import { useAdminFeedback } from './useAdminFeedback'
import { EditorActionRow } from './EditorActions'
import { AdminMessage } from './AdminMessage'
import { EditorSection } from './EditorSection'
import { Fields } from './Fields'
import { EditorFieldRow, EditorFieldGrid, EditorFormGroup } from './EditorFieldRow'
import { Panel } from './EditorPanels'
import { TranslationStatus, TranslationMetadata } from './TranslationStatus'
import { TranslationCandidates } from './TranslationCandidates'
import { useExplicitFieldErrors, type FieldIssue } from './SectionSave'
import { useEditableRecord } from './useEditableRecord'
import { FieldConflicts } from './FieldConflicts'
import { canPopulateHikeSection } from '@/admin/hikeAutomation'
import type { Identity } from '@/admin/entities'
import { confirmAdmin } from '@/admin/confirm'
import { hikeTranslationReady } from '@/admin/hikeWorkflow'
import messages from '@/admin/messages/en.json'
import { changes } from '@/admin/persistence'
import { api, ApiError } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import {
  text,
  record,
  translationResources,
  schemaFor,
  writeValue,
  valuesEqual,
  type Json,
  type TranslationResource,
} from '@/admin/resources'

const translationLabels: Partial<Record<string, string>> = {
  ...messages.entityEditor.locationCaptions,
  title: messages.achievementTitle,
  description: messages.achievementDescription,
  alt: messages.galleryDescription,
  caption: messages.galleryCaptionField,
}

const hikeContentLabels: Partial<Record<string, string>> = {
  title: messages.hikeEditor.title,
  tagline: messages.hikeEditor.tagline,
  summary_markdown: messages.hikeEditor.summary,
  description_markdown: messages.hikeEditor.article,
}

export function TranslationRequest({
  onDirtyChange,
}: { onDirtyChange?: (pending: boolean) => void } = {}) {
  const [kind, setKind] = useState('')
  const [listRevision, setListRevision] = useState(0)
  const [locale, setLocale] = useState('')
  const [include, setInclude] = useState(false)
  const { feedback, show: setMessage } = useAdminFeedback()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    onDirtyChange?.(busy)
    return () => onDirtyChange?.(false)
  }, [busy, onDirtyChange])
  async function submit() {
    if (
      !(await confirmAdmin(
        'paid',
        messages.queueConfirmation
          .replace('{scope}', include ? messages.flaggedMissingAndOutdated : messages.flagged)
          .replace('{entity}', kind || messages.allEntityTypes)
          .replace('{locale}', locale || messages.bothTargetLanguages),
      ))
    ) {
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const result = record(
        await api('translations/requeue', 'POST', {
          include_outdated: include,
          ...(kind ? { entity_type: kind } : {}),
          ...(locale ? { locale } : {}),
        }),
      )
      setListRevision((previous) => previous + 1)
      setMessage(
        messages.queueResult
          .replace('{queued}', text(result.queued))
          .replace('{skipped}', text(result.skipped)),
        '',
        'success',
      )
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.requestFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Stack spacing={2}>
      <Typography component="h1" variant="h5">
        {messages.requestTranslations}
      </Typography>
      <Alert severity="info">{messages.onlyThisActionRequestsPaidTranslation}</Alert>
      <EditorFieldGrid>
        <TextField
          select
          label={messages.entityType}
          value={kind}
          onChange={(event) => {
            setKind(event.target.value)
          }}
        >
          <MenuItem value="">{messages.allTypes}</MenuItem>
          {translationResources.map((item) => (
            <MenuItem key={item.kind} value={item.kind}>
              {item.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label={messages.targetLanguage}
          value={locale}
          onChange={(event) => {
            setLocale(event.target.value)
          }}
        >
          <MenuItem value="">{messages.swedishAndCzech}</MenuItem>
          <MenuItem value="sv">{messages.swedish}</MenuItem>
          <MenuItem value="cs">{messages.czech}</MenuItem>
        </TextField>
        <TextField
          select
          label={messages.scope}
          value={include ? 'broader' : 'flagged'}
          onChange={(event) => {
            setInclude(event.target.value === 'broader')
          }}
        >
          <MenuItem value="flagged">{messages.flaggedOnlyNeedsRetranslation}</MenuItem>
          <MenuItem value="broader">{messages.alsoIncludeMissingAndOutdated}</MenuItem>
        </TextField>
      </EditorFieldGrid>
      {busy && <OperationStatus label={messages.persistence.requesting} />}
      <TranslationCandidates
        key={`${kind}-${locale}-${String(include)}-${String(listRevision)}`}
        entityType={kind}
        locale={locale}
        includeOutdated={include}
      />
      <Button
        variant="contained"
        disabled={busy}
        onClick={() => {
          void submit()
        }}
      >
        {messages.reviewAndRequestTranslations}
      </Button>
      {feedback.message && <AdminMessage message={feedback.message} severity={feedback.severity} />}
    </Stack>
  )
}

export function TranslationEditor({
  resource,
  onDirtyChange,
  publicationIssues,
  onWriteChange,
  id,
  entity,
  title = messages.translations,
  sectionId,
  blocked = false,
  hikeLocales,
  onHikeLocaleSaved,
  fixedLocale,
  saveRef,
  onSignature,
  sourceExists = true,
  onAvailability,
}: {
  onWriteChange?: (started: boolean) => void
  publicationIssues?: FieldIssue[]
  onDirtyChange?: (dirty: boolean) => void
  resource: TranslationResource
  id: string
  entity?: Identity
  title?: string
  sectionId?: string
  blocked?: boolean
  onAvailability?: (locale: string, available: boolean) => void
  sourceExists?: boolean
  onSignature?: (signature: string) => void
  saveRef?: React.Ref<(explicit: boolean) => Promise<boolean>>
  fixedLocale?: string
  hikeLocales?: string[]
  onHikeLocaleSaved?: (locale: string) => void
}) {
  const publicationId = useId()
  const owner = useContext(DraftOwner)
  const form = useRef<HTMLDivElement>(null)
  const validation = useExplicitFieldErrors(sectionId, form)
  const [labelAvailability, setLabelAvailability] = useState<Record<string, boolean>>({})
  const updateLabelAvailability = useCallback((language: string, available: boolean) => {
    setLabelAvailability((current) => ({ ...current, [language]: available }))
  }, [])

  const translationCount = !hikeLocales
    ? Object.keys(labelAvailability).length === 2
      ? Object.values(labelAvailability).filter(Boolean).length
      : undefined
    : hikeLocales.length
  const [locale, setLocale] = useState(fixedLocale ?? 'sv')
  const [revisions, setRevisions] = useState<Record<string, number>>({})
  const edits = useEditableRecord(() => null)
  const { value, baseline: savedValue, edit: setValue } = edits
  const dirty = !valuesEqual(value, savedValue)
  useEffect(() => {
    onSignature?.(dirty ? JSON.stringify(value) : '')
  }, [dirty, value, onSignature])
  const [metadata, setMetadata] = useState<Record<string, Json>>({})
  const { feedback, show: setMessage } = useAdminFeedback()
  useEffect(() => {
    if (fixedLocale && metadata.locale) {
      onAvailability?.(
        fixedLocale,
        metadata.locale === fixedLocale && metadata.review_status !== 'missing',
      )
    }
  }, [fixedLocale, metadata, onAvailability])
  const [busy, setBusy] = useState(Boolean(fixedLocale))
  const [writing, setWriting] = useState(false)
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => {
      onDirtyChange?.(false)
    }
  }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!writing) {
      return
    }
    onWriteChange?.(true)
    return () => {
      onWriteChange?.(false)
    }
  }, [writing, onWriteChange])
  const contentSchema = schemaFor(resource.english)
  const schema = resource.excludedTranslationFields
    ? {
        ...contentSchema,
        properties: Object.fromEntries(
          Object.entries(contentSchema.properties ?? {}).filter(
            ([key]) => !resource.excludedTranslationFields?.includes(key),
          ),
        ),
      }
    : contentSchema

  async function readLocale(signal?: AbortSignal) {
    if (fixedLocale && !sourceExists) {
      edits.accept(writeValue(schema, {}))
      setMetadata({ locale, review_status: 'missing' })
      setBusy(false)
      return
    }
    try {
      const result = record(
        await api(`${resource.name}/${id}?locale=${locale}`, 'GET', undefined, signal),
      )
      if (signal?.aborted) {
        return
      }
      const meta = record(result.translation)
      const hasTranslation = meta.locale === locale && meta.review_status !== 'missing'
      const content = resource.kind === 'hike' ? meta : result
      setMetadata(meta)
      edits.accept(writeValue(schema, hasTranslation ? content : {}))
      setMessage('')
    } catch (error) {
      if (signal?.aborted) {
        return
      }
      if (error instanceof ApiError && error.status === 404 && value === null) {
        edits.accept(writeValue(schema, {}))
        setMetadata({ locale, review_status: 'missing' })
        setMessage('')
        return
      }
      setMessage(error instanceof Error ? error.message : messages.translationUnavailable, 'load')
    } finally {
      if (!signal?.aborted) {
        setBusy(false)
      }
    }
  }
  function load() {
    setBusy(true)
    setMessage('')
    return readLocale()
  }
  const loadInitial = useEffectEvent(readLocale)
  useEffect(() => {
    if (!fixedLocale) {
      return
    }
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void loadInitial(controller.signal)
      }
    })
    return () => {
      controller.abort()
    }
  }, [fixedLocale])
  async function save(explicit: boolean) {
    validation.clear()
    const submitted = value
    if (!dirty && metadata.locale === locale && metadata.review_status !== 'missing') {
      return
    }
    setWriting(true)
    setBusy(true)
    setMessage('')
    try {
      const path = `${resource.name}/${id}/translations/${locale}`
      const before =
        metadata.locale === locale && metadata.review_status !== 'missing' && savedValue
          ? savedValue
          : Object.fromEntries(Object.keys(record(submitted)).map((key) => [key, null]))
      const saved = await saveFields(draftPath(path, owner), before, submitted || {}, explicit)
      const canonical = writeValue(schema, saved)
      edits.accept(canonical, changes(savedValue, submitted))
      if (hikeTranslationReady(saved)) {
        onHikeLocaleSaved?.(locale)
      }
      setMetadata((previous) => ({
        locale,
        ...record(record(saved).translation),
        review_status:
          record(saved).review_status ??
          record(record(saved).translation).review_status ??
          previous.review_status,
        is_outdated: false,
      }))
      setRevisions((current) => ({ ...current, [locale]: (current[locale] || 0) + 1 }))
      return true
    } catch (error) {
      if (!validation.report(error, explicit)) {
        setMessage(error instanceof Error ? error.message : messages.saveFailed, 'save')
      }
    } finally {
      setWriting(false)
      setBusy(false)
    }
  }
  useImperativeHandle(saveRef, () => async (explicit) => {
    if (!dirty) {
      return true
    }
    if (busy || blocked || edits.conflicts.length > 0) {
      return false
    }
    return (await save(explicit)) === true
  })
  async function selectValue(nextLocale: string) {
    if (dirty && !(await confirmAdmin('discard', messages.discardUnsavedChanges))) {
      return
    }
    validation.clear()
    setLocale(nextLocale)
    edits.reset(null)
    setMetadata({})
    setMessage('')
  }
  const loadAction = value === null && (
    <Button
      variant="contained"
      disabled={busy}
      onClick={() => {
        void load()
      }}
    >
      {messages.loadTranslation}
    </Button>
  )
  const saveAction = value !== null && !saveRef && (
    <PersistenceControls
      divider={false}
      persisted={metadata.locale === locale && metadata.review_status !== 'missing'}
      signature={dirty ? JSON.stringify([locale, value]) : ''}
      pending={writing}
      blocked={blocked || busy || edits.conflicts.length > 0}
      action={messages.saveManualTranslation}
      failure={feedback.target === 'save' ? feedback.message : undefined}
      invalid={Object.keys(validation.issues).length > 0}
      reason={
        blocked
          ? messages.persistence.sourceFirst
          : edits.conflicts.length > 0
            ? messages.persistence.reviewFirst
            : undefined
      }
      onSave={async (explicit) => {
        await save(explicit)
      }}
    />
  )
  const contents = (
    <Stack ref={form} spacing={1.25}>
      {blocked && <Alert severity="info">{messages.persistence.sourceFirst}</Alert>}
      {busy && !writing && (
        <OperationStatus
          label={messages.persistence.loadingLocale.replace(
            '{language}',
            locale === 'sv' ? messages.swedish : messages.czech,
          )}
        />
      )}
      {!fixedLocale && (
        <FormControl component="fieldset" disabled={busy}>
          <FormLabel component="legend">{messages.language}</FormLabel>
          <RadioGroup
            aria-label={messages.language}
            value={locale}
            onChange={(event) => {
              void selectValue(event.target.value)
            }}
          >
            <Stack direction={{ xs: 'column', sm: 'row' }} flexWrap="wrap" useFlexGap gap={3}>
              {[
                { value: 'sv', label: messages.swedish },
                { value: 'cs', label: messages.czech },
              ].map((language) => {
                const issue = publicationIssues?.find(
                  ({ path }) => path[0] === 'translations' && path[1] === language.value,
                )
                const issueId = publicationId + '-' + language.value
                return (
                  <Stack
                    key={language.value}
                    data-field={'translations.' + language.value}
                    spacing={1}
                    sx={{ minWidth: 0 }}
                  >
                    <FormControlLabel
                      value={language.value}
                      control={
                        <Radio
                          color={issue ? 'error' : 'primary'}
                          sx={issue ? { color: 'error.main' } : undefined}
                          slotProps={{
                            input: {
                              'aria-invalid': issue ? true : undefined,
                              'aria-describedby': issue ? issueId : undefined,
                            },
                          }}
                        />
                      }
                      label={language.label}
                    />
                    {issue && (
                      <Typography id={issueId} color="error">
                        {issue.message}
                      </Typography>
                    )}
                    <TranslationStatus
                      key={`${resource.name}-${id}-${language.value}`}
                      revision={revisions[language.value] || 0}
                      resource={resource}
                      id={id}
                      locale={language.value}
                      onAvailability={hikeLocales ? undefined : updateLabelAvailability}
                    />
                  </Stack>
                )
              })}
            </Stack>
          </RadioGroup>
        </FormControl>
      )}

      {feedback.message && feedback.target === 'load' && (
        <AdminMessage message={feedback.message} severity={feedback.severity} />
      )}
      {value !== null && (
        <>
          {!fixedLocale && (
            <Typography variant="subtitle1">
              {locale === 'sv' ? messages.swedish : messages.czech}
            </Typography>
          )}
          <EditorFieldset disabled={blocked}>
            {fixedLocale && schema.properties?.geographic_label ? (
              <EditorFormGroup width="wide">
                <EditorFieldRow
                  labelAdornment={
                    <HikeAutomationIndicator
                      section="geographic-label-translations"
                      field={fixedLocale + '.geographic_label'}
                      fieldLabel={fixedLocale === 'sv' ? messages.swedish : messages.czech}
                    />
                  }
                >
                  <div data-field="geographic_label">
                    <Fields
                      bare
                      compact
                      schema={schema.properties.geographic_label}
                      path="geographic_label"
                      label="geographic_label"
                      displayLabel={fixedLocale === 'sv' ? messages.swedish : messages.czech}
                      issues={validation.issues}
                      value={record(value).geographic_label ?? null}
                      onChange={(next) => {
                        setValue({ ...record(value), geographic_label: next })
                      }}
                    />
                  </div>
                </EditorFieldRow>
                <EditorFieldRow controlOnly>
                  <TranslationMetadata metadata={metadata} locale={locale} />
                </EditorFieldRow>
              </EditorFormGroup>
            ) : (
              <EditorFormGroup width="wide">
                {Object.entries(schema.properties ?? {}).map(([field, shape]) => {
                  const hike = resource.kind === 'hike'
                  const label = hike ? hikeContentLabels[field] : translationLabels[field]
                  return (
                    <EditorFieldRow
                      key={field}
                      editorial={
                        field.includes('markdown') ||
                        field.includes('note') ||
                        field === 'description'
                      }
                      labelAdornment={
                        hike && canPopulateHikeSection('translations', [field]) ? (
                          <HikeAutomationIndicator
                            section="translations"
                            field={field}
                            fieldLabel={label}
                          />
                        ) : undefined
                      }
                    >
                      <div data-field={field}>
                        <Fields
                          schema={shape}
                          compact
                          bare
                          path={field}
                          label={field}
                          displayLabel={label}
                          required={schema.required?.includes(field)}
                          issues={validation.issues}
                          value={record(value)[field] ?? null}
                          onChange={(next) => {
                            setValue({ ...record(value), [field]: next })
                          }}
                        />
                      </div>
                    </EditorFieldRow>
                  )
                })}
              </EditorFormGroup>
            )}
          </EditorFieldset>
          <EditorFieldset disabled={blocked}>
            <FieldConflicts state={edits} resolve={edits.resolve} />
          </EditorFieldset>
          {saveRef && feedback.target === 'save' && feedback.message && (
            <AdminMessage message={feedback.message} severity={feedback.severity} />
          )}
        </>
      )}
    </Stack>
  )
  if (fixedLocale) {
    return (
      <>
        {contents}
        {!busy && loadAction}
        {saveAction}
      </>
    )
  }
  const panel = (
    <Stack>
      <Panel dirty={dirty} title={title} icon={Languages} entity={entity} accentHeading>
        {contents}
      </Panel>
      {loadAction && <EditorActionRow>{loadAction}</EditorActionRow>}
      {saveAction}
    </Stack>
  )
  if (!sectionId) {
    return panel
  }
  return (
    <EditorSection
      canFillFromImport={
        resource.kind === 'hike' &&
        value !== null &&
        canPopulateHikeSection('translations', Object.keys(schema.properties ?? {}))
      }
      title={title}
      nestedDirty={dirty}
      validationError={Boolean(publicationIssues?.length)}
      sectionId={sectionId}
      progress={
        publicationIssues?.length || translationCount === 1 || translationCount === 0
          ? 'incomplete'
          : translationCount === 2
            ? 'ready'
            : undefined
      }
      summary={
        blocked
          ? messages.editor.afterSaving
          : translationCount === undefined
            ? undefined
            : messages.hikeWorkflow.translations.replace('{count}', String(translationCount))
      }
    >
      {panel}
    </EditorSection>
  )
}
