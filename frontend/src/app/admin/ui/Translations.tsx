'use client'

import { useCallback, useState } from 'react'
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

import { useAdminFeedback } from './useAdminFeedback'
import { AdminMessage } from './AdminMessage'
import { EditorSection } from './EditorSection'
import { Fields } from './Fields'
import { TranslationStatus } from './TranslationStatus'
import { TranslationCandidates } from './TranslationCandidates'
import { hikeTranslationReady } from '@/admin/hikeWorkflow'
import messages from '@/admin/messages/en.json'
import { api, ApiError } from '@/admin/client'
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

export function TranslationRequest() {
  const [kind, setKind] = useState('')
  const [listRevision, setListRevision] = useState(0)
  const [locale, setLocale] = useState('')
  const [include, setInclude] = useState(false)
  const { feedback, show: setMessage } = useAdminFeedback()
  const [busy, setBusy] = useState(false)
  async function submit() {
    if (
      !window.confirm(
        messages.queueConfirmation
          .replace('{scope}', include ? messages.flaggedMissingAndOutdated : messages.flagged)
          .replace('{entity}', kind || messages.allEntityTypes)
          .replace('{locale}', locale || messages.bothTargetLanguages),
      )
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
      <TranslationCandidates
        key={`${kind}-${locale}-${String(include)}-${String(listRevision)}`}
        entityType={kind}
        locale={locale}
        includeOutdated={include}
      />
      <Button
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
  id,
  source,
  title = messages.translations,
  sectionId,
  blocked = false,
  hikeLocales,
  onHikeLocaleSaved,
}: {
  resource: TranslationResource
  id: string
  source: Json
  title?: string
  sectionId?: string
  blocked?: boolean
  hikeLocales?: string[]
  onHikeLocaleSaved?: (locale: string) => void
}) {
  const [labelAvailability, setLabelAvailability] = useState<Record<string, boolean>>({})
  const updateLabelAvailability = useCallback((language: string, available: boolean) => {
    setLabelAvailability((current) => ({ ...current, [language]: available }))
  }, [])

  const translationCount = !hikeLocales
    ? Object.keys(labelAvailability).length === 2
      ? Object.values(labelAvailability).filter(Boolean).length
      : undefined
    : hikeLocales.length
  const [locale, setLocale] = useState('sv')
  const [statusRevision, setStatusRevision] = useState(0)
  const [value, setValue] = useState<Json>(null)
  const [savedValue, setSavedValue] = useState<Json>(null)
  const dirty = !valuesEqual(value, savedValue)
  const [metadata, setMetadata] = useState<Record<string, Json>>({})
  const { feedback, show: setMessage } = useAdminFeedback()
  const [busy, setBusy] = useState(false)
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
  async function load() {
    if (dirty && !window.confirm(messages.discardUnsavedChanges)) {
      return
    }
    setStatusRevision((previous) => previous + 1)
    setBusy(true)
    setMessage('')
    try {
      const result = record(await api(`${resource.name}/${id}?locale=${locale}`))
      setMetadata(record(result.translation))
      const loaded = writeValue(schema, resource.kind === 'hike' ? result.translation : result)
      setValue(loaded)
      setSavedValue(record(result.translation).locale === locale ? loaded : null)
      setMessage('')
    } catch (error) {
      setValue(error instanceof ApiError && error.status === 404 ? sourceContent : null)
      setSavedValue(null)
      setMetadata({ locale, review_status: 'missing' })
      setMessage(error instanceof Error ? error.message : messages.translationUnavailable, 'load')
    } finally {
      setBusy(false)
    }
  }
  async function save(review?: string) {
    const submitted = value
    if (
      metadata.review_status === 'manual' &&
      review &&
      review !== 'manual' &&
      !window.confirm(messages.removeManualProtection)
    ) {
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const saved = await api(
        `${resource.name}/${id}/translations/${locale}${review ? '/review' : ''}`,
        'PUT',
        review ? { review_status: review } : submitted || {},
      )
      if (!review) {
        setSavedValue(submitted)
        if (hikeTranslationReady(saved)) {
          onHikeLocaleSaved?.(locale)
        }
      }
      setMetadata((previous): Record<string, Json> =>
        review
          ? { ...previous, review_status: review }
          : { locale, review_status: 'manual', is_outdated: false },
      )
      setStatusRevision((previous) => previous + 1)
      setMessage(
        review
          ? messages.reviewStatusSavedNoWorkWas
          : messages.manualTranslationSavedAndProtectedFrom,
        '',
        'success',
      )
    } catch (error) {
      setMessage(error instanceof Error ? error.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <EditorSection
      title={title}
      dirty={dirty}
      disabled={blocked}
      sectionId={sectionId}
      progress={
        blocked
          ? 'unavailable'
          : translationCount === undefined
            ? undefined
            : translationCount === 2
              ? 'ready'
              : 'incomplete'
      }
      summary={
        blocked
          ? messages.editor.afterSaving
          : translationCount === undefined
            ? undefined
            : messages.hikeWorkflow.translations.replace('{count}', String(translationCount))
      }
    >
      <Stack spacing={3}>
        <FormControl component="fieldset" disabled={busy}>
          <FormLabel component="legend">{messages.language}</FormLabel>
          <RadioGroup
            aria-label={messages.language}
            value={locale}
            onChange={(event) => {
              if (dirty && !window.confirm(messages.discardUnsavedChanges)) {
                return
              }
              setLocale(event.target.value)
              setValue(null)
              setSavedValue(null)
              setMetadata({})
              setMessage('')
            }}
          >
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
              {[
                { value: 'sv', label: messages.swedish },
                { value: 'cs', label: messages.czech },
              ].map((language) => (
                <Stack key={language.value} spacing={1} sx={{ flex: 1, minWidth: 0 }}>
                  <FormControlLabel
                    value={language.value}
                    control={<Radio />}
                    label={language.label}
                  />
                  <TranslationStatus
                    key={`${resource.name}-${id}-${language.value}-${String(statusRevision)}`}
                    resource={resource}
                    id={id}
                    locale={language.value}
                    onAvailability={hikeLocales ? undefined : updateLabelAvailability}
                  />
                </Stack>
              ))}
            </Stack>
          </RadioGroup>
        </FormControl>
        <Button
          disabled={busy}
          onClick={() => {
            void load()
          }}
        >
          {messages.loadTranslation}
        </Button>
        {feedback.message && feedback.target === 'load' && (
          <AdminMessage message={feedback.message} severity={feedback.severity} />
        )}
        {value !== null && (
          <>
            {metadata.locale && metadata.locale !== locale && (
              <Alert severity="info">{messages.showingFallbackContentSaveToCreate}</Alert>
            )}
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
              <Stack sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h6">{messages.englishSource}</Typography>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {JSON.stringify(sourceContent, null, 2)}
                </pre>
              </Stack>
              <Stack sx={{ flex: 1, minWidth: 0 }}>
                <Fields
                  schema={schema}
                  value={value}
                  onChange={setValue}
                  label={messages.translation}
                />
              </Stack>
            </Stack>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
              <Button
                disabled={busy}
                onClick={() => {
                  void save()
                }}
              >
                {messages.saveManualTranslation}
              </Button>
              {['unreviewed', 'approved', 'needs_retranslation', 'manual'].map((status) => (
                <Button
                  key={status}
                  variant="outlined"
                  disabled={busy}
                  onClick={() => {
                    void save(status)
                  }}
                >
                  {status.replaceAll('_', ' ')}
                </Button>
              ))}
            </Stack>
          </>
        )}
        {feedback.message && feedback.target !== 'load' && (
          <AdminMessage message={feedback.message} severity={feedback.severity} />
        )}
      </Stack>
    </EditorSection>
  )
}
