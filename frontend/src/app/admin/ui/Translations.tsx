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
  Box,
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
import { HikeAutomationIndicator } from './HikeAutomationIndicator'
import { DraftOwner, draftPath, OperationStatus, PersistenceControls } from './PersistenceControls'

import { useAdminFeedback } from './useAdminFeedback'
import { AdminMessage } from './AdminMessage'
import { EditorSection } from './EditorSection'
import { UnsavedBadge } from './UnsavedBadge'
import { Fields } from './Fields'
import { EditorFieldRow } from './EditorFieldRow'
import { Panel } from './HikeWorkspace/Panels'
import { TranslationStatus, TranslationMetadata } from './TranslationStatus'
import { TranslationCandidates } from './TranslationCandidates'
import { useExplicitFieldErrors, type FieldIssue } from './SectionSave'
import { useEditableRecord } from './useEditableRecord'
import { FieldConflicts } from './FieldConflicts'
import { canPopulateHikeSection } from '@/admin/hikeAutomation'
import { nestedRecordSx } from '@/admin/palette'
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
  source,
  title = messages.translations,
  sectionId,
  blocked = false,
  hikeLocales,
  onHikeLocaleSaved,
  inline = false,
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
  source: Json
  title?: string
  sectionId?: string
  blocked?: boolean
  inline?: boolean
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
  const validation = useExplicitFieldErrors(sectionId, fixedLocale || inline ? form : undefined)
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
  const sourceContent = writeValue(schema, source)

  async function readLocale(signal?: AbortSignal) {
    if (fixedLocale && !sourceExists) {
      edits.accept({ geographic_label: null })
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
      setMetadata(record(result.translation))
      const loaded = writeValue(schema, resource.kind === 'hike' ? result.translation : result)
      const meta = record(result.translation)
      edits.accept(
        fixedLocale && (meta.locale !== locale || meta.review_status === 'missing')
          ? { geographic_label: null }
          : loaded,
      )
      setMessage('')
    } catch (error) {
      if (signal?.aborted) {
        return
      }
      if (error instanceof ApiError && error.status === 404 && value === null) {
        edits.accept(fixedLocale ? { geographic_label: null } : sourceContent)
        setMetadata({ locale, review_status: 'missing' })
        if (fixedLocale) {
          setMessage('')
          return
        }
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
  async function save(review?: string, explicit = true) {
    validation.clear()
    const submitted = value
    if (
      metadata.review_status === 'manual' &&
      review &&
      review !== 'manual' &&
      !(await confirmAdmin('review', messages.removeManualProtection))
    ) {
      return
    }
    if (!review && !dirty && metadata.locale === locale && metadata.review_status !== 'missing') {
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
      const saved = review
        ? await api(path + '/review', 'PUT', {
            review_status: review,
            expected: metadata.review_status ?? null,
          })
        : await saveFields(draftPath(path, owner), before, submitted || {}, explicit)
      if (!review) {
        const canonical = writeValue(schema, saved)
        edits.accept(canonical, changes(savedValue, submitted))
        if (hikeTranslationReady(saved)) {
          onHikeLocaleSaved?.(locale)
        }
      }
      setMetadata((previous): Record<string, Json> =>
        review
          ? { ...previous, review_status: review }
          : {
              locale,
              ...record(record(saved).translation),
              review_status:
                record(saved).review_status ??
                record(record(saved).translation).review_status ??
                previous.review_status,
              is_outdated: false,
            },
      )
      setRevisions((current) => ({ ...current, [locale]: (current[locale] || 0) + 1 }))
      if (review) {
        setMessage(messages.reviewStatusSavedNoWorkWas, 'review', 'success')
      }
      return true
    } catch (error) {
      if (!validation.report(error, explicit)) {
        setMessage(
          error instanceof Error ? error.message : messages.saveFailed,
          review ? 'review' : 'save',
        )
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
    return (await save(undefined, explicit)) === true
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
  const loadAction = ((!fixedLocale && !inline) || value === null) && (
    <Button
      variant={inline ? 'contained' : undefined}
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
        await save(undefined, explicit)
      }}
    />
  )
  const contents = (
    <Stack ref={form} spacing={fixedLocale || inline ? 1.25 : 3}>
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
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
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
                    sx={{ flex: inline ? undefined : 1, minWidth: 0 }}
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

      {!inline && loadAction}
      {feedback.message && feedback.target === 'load' && (
        <AdminMessage message={feedback.message} severity={feedback.severity} />
      )}
      {value !== null && (
        <Stack spacing={1.5} sx={fixedLocale ? { p: 0 } : nestedRecordSx(!inline && dirty)}>
          {!fixedLocale && !inline && dirty && <UnsavedBadge />}
          {!fixedLocale &&
            (metadata.review_status === 'missing' ||
              (metadata.locale && metadata.locale !== locale)) && (
              <Alert severity="info">{messages.showingFallbackContentSaveToCreate}</Alert>
            )}
          <Stack direction={{ xs: 'column', md: fixedLocale ? 'column' : 'row' }} spacing={2}>
            {!fixedLocale && !inline && (
              <Stack sx={{ flex: 1, minWidth: 0 }} gap={1}>
                <Typography variant="subtitle1">{messages.englishSource}</Typography>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {JSON.stringify(sourceContent, null, 2)}
                </pre>
              </Stack>
            )}
            <Stack sx={{ flex: 1, minWidth: 0 }} gap={1}>
              {inline && (
                <Typography variant="subtitle1">
                  {locale === 'sv' ? messages.swedish : messages.czech}
                </Typography>
              )}
              <fieldset
                disabled={blocked}
                style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              >
                {inline ? (
                  <Stack gap={1.5}>
                    {Object.entries(schema.properties ?? {}).map(([field, shape]) => (
                      <EditorFieldRow
                        key={field}
                        compact
                        stacked={field === 'tagline' || field.includes('markdown')}
                        labelAdornment={
                          <HikeAutomationIndicator
                            section="translations"
                            field={field}
                            fieldLabel={hikeContentLabels[field]}
                          />
                        }
                      >
                        <div data-field={field}>
                          <Fields
                            schema={shape}
                            compact
                            bare
                            path={field}
                            label={field}
                            displayLabel={hikeContentLabels[field]}
                            required={schema.required?.includes(field)}
                            issues={validation.issues}
                            value={record(value)[field] ?? null}
                            onChange={(next) => {
                              setValue({ ...record(value), [field]: next })
                            }}
                          />
                        </div>
                      </EditorFieldRow>
                    ))}
                  </Stack>
                ) : fixedLocale && schema.properties?.geographic_label ? (
                  <EditorFieldRow
                    compact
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
                ) : (
                  <Fields
                    bare={Boolean(fixedLocale)}
                    compact={Boolean(fixedLocale)}
                    schema={schema}
                    issues={validation.issues}
                    value={value}
                    onChange={setValue}
                    label={messages.translation}
                  />
                )}
              </fieldset>
            </Stack>
          </Stack>
          {fixedLocale && (
            <Box sx={{ paddingInlineStart: 'calc(var(--admin-field-label-width) + 12px)' }}>
              <TranslationMetadata metadata={metadata} locale={locale} />
            </Box>
          )}
          <fieldset disabled={blocked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <FieldConflicts state={edits} resolve={edits.resolve} />
          </fieldset>
          {saveRef && feedback.target === 'save' && feedback.message && (
            <AdminMessage message={feedback.message} severity={feedback.severity} />
          )}
          {!inline && saveAction}
          {!inline && !fixedLocale && (
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
              {['unreviewed', 'approved', 'needs_retranslation', 'manual'].map((status) => (
                <Button
                  key={status}
                  variant="outlined"
                  disabled={busy || blocked}
                  onClick={() => {
                    void save(status)
                  }}
                >
                  {status.replaceAll('_', ' ')}
                </Button>
              ))}
            </Stack>
          )}
        </Stack>
      )}
      {feedback.message && feedback.target === 'review' && (
        <AdminMessage message={feedback.message} severity={feedback.severity} />
      )}
    </Stack>
  )
  if (fixedLocale || (inline && !sectionId)) {
    return (
      <>
        {contents}
        {inline && (
          <>
            {loadAction}
            {saveAction}
          </>
        )}
      </>
    )
  }
  return (
    <EditorSection
      canFillFromImport={
        inline &&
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
      {inline ? (
        <Stack gap={2}>
          <Panel dirty={dirty} title={title} icon={Languages}>
            {contents}
          </Panel>
          {loadAction}
          {saveAction}
        </Stack>
      ) : (
        contents
      )}
    </EditorSection>
  )
}
