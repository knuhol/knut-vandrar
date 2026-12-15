import { useCallback, useRef, useState } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  LinearProgress,
  Stack,
  Typography,
} from '@mui/material'
import {
  IconChevronDown,
  IconAlertCircle,
  IconHistory,
  IconAlertTriangle,
} from '@tabler/icons-react'
import type { FromSchema } from 'fets'

import { PanelStack } from '../EditorPanels/EditorPanels'
import { LanguageIndicator } from '../LanguageIndicator/LanguageIndicator'
import { ReadError } from '../ReadError'
import {
  adminTranslationTime,
  TranslationOwnerLink,
  TranslationSurface,
} from '../TranslationWorkspaceParts/TranslationWorkspaceParts'
import { useTranslationPoll } from '../useTranslationPoll'
import styles from './TranslationProcessing.module.scss'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import {
  translationMessages as m,
  TRANSLATION_CHANGED,
  translationSubmissionFeedback,
  type TranslationSchema,
} from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'

const ENDPOINT = 'translations/processing'
const stages = ['succeeded', 'running', 'queued', 'retry', 'failed', 'superseded'] as const
const PAGE_SIZE = 20
const JOBS_PAGE_SIZE = 30
type Processing = FromSchema<TranslationSchema['ProcessingRead']>
type Job = Processing['jobs']['items'][number]
type Batch = Omit<FromSchema<TranslationSchema['ModelProgress']>, 'counts'> & {
  counts: Partial<Record<(typeof stages)[number], number>>
}
type Submission = FromSchema<TranslationSchema['Submission']>
type BatchPage = { items: Batch[]; limit: number; offset: number; total: number }

function backoff(job: Job) {
  return job.status === 'queued' && job.attempts > 0 && Date.parse(job.available_at) > Date.now()
}

function dated(value: string) {
  return adminTranslationTime.format(new Date(value))
}

function totals(batch: Batch) {
  const counts = batch.counts
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0)
  const finished = (counts.succeeded ?? 0) + (counts.superseded ?? 0) + (counts.failed ?? 0)

  return { total, finished }
}

export function TranslationProcessing({
  onBusy,
  refreshCounts,
}: {
  onBusy: (busy: boolean) => void
  refreshCounts: () => void
}) {
  const [history, setHistory] = useState(false)
  const [offset, setOffset] = useState(0)
  const [jobOffset, setJobOffset] = useState(0)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>()
  const running = useRef(false)
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api(
        `${ENDPOINT}?scope=attention&limit=${String(JOBS_PAGE_SIZE)}&offset=${String(jobOffset)}`,
        'GET',
        undefined,
        signal,
      )) as unknown as Processing,
    [jobOffset],
  )
  const loadHistory = useCallback(
    async (signal: AbortSignal) =>
      (await api(
        `${ENDPOINT}/submissions?limit=${String(PAGE_SIZE)}&offset=${String(offset)}`,
        'GET',
        undefined,
        signal,
      )) as unknown as BatchPage,
    [offset],
  )
  const processing = useTranslationPoll(history ? undefined : load)
  const submissions = useTranslationPoll(history ? loadHistory : undefined)

  async function retry(job: Job) {
    const model = job.retry_model
    if (!model || running.current) {
      return
    }
    running.current = true
    onBusy(true)
    setPending(true)
    setFeedback(undefined)
    try {
      const locale =
        job.target_locale === 'sv' || job.target_locale === 'cs' || job.target_locale === 'en'
          ? messages.galleryLanguages[job.target_locale]
          : job.target_locale
      const detail = (job.provider_outcome === 'uncertain' ? m.confirmUncertain : m.confirmJobRetry)
        .replace('{language}', locale)
        .replace('{field}', job.field_label?.toLowerCase() ?? m.field.toLowerCase())
        .replace('{owner}', job.owner?.title ?? job.entity_id)
        .replace('{model}', model)
      if (!(await confirmAdmin('retryTranslation', detail, model))) {
        return
      }
      const result = (await api(`${ENDPOINT}/${job.id}/retry`, 'POST', {
        model,
        confirm_paid: true,
        confirm_additional_charge: true,
      })) as unknown as Submission
      setFeedback({ text: translationSubmissionFeedback(result), error: false })
      window.dispatchEvent(new Event(TRANSLATION_CHANGED))
      refreshCounts()
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : messages.requestFailed,
        error: true,
      })
      processing.refresh()
      submissions.refresh()
    } finally {
      running.current = false
      onBusy(false)
      setPending(false)
    }
  }

  const current = processing.data
  const failed =
    current?.jobs.items.filter(
      (job) => job.status === 'failed' || job.provider_outcome === 'uncertain',
    ) ?? []
  const scheduled = current?.jobs.items.filter((job) => backoff(job)) ?? []

  return (
    <Stack className={styles.workspace}>
      <Stack className={styles.jobs}>
        <Stack className={styles.toolbar} direction="row">
          <Typography component="h2" variant="h6">
            {history ? m.submissionHistory : m.currentSubmissions}
          </Typography>
          <Button
            variant="outlined"
            startIcon={<IconHistory size={16} />}
            disabled={pending}
            onClick={() => {
              setHistory(!history)
              setFeedback(undefined)
            }}
          >
            {history ? m.currentSubmissions : m.submissionHistory}
          </Button>
        </Stack>
        {feedback && <Alert severity={feedback.error ? 'error' : 'success'}>{feedback.text}</Alert>}
        {history ? (
          <>
            {submissions.error && (
              <ReadError message={submissions.error} retry={submissions.refresh} />
            )}
            {submissions.data &&
              (submissions.data.total ? (
                <TranslationSurface>
                  {submissions.data.items.map((batch) => (
                    <HistoryBatch
                      key={batch.submission_id}
                      batch={batch}
                      disabled={pending}
                      retry={retry}
                    />
                  ))}
                </TranslationSurface>
              ) : (
                <Typography color="text.secondary">{m.noSubmissionHistory}</Typography>
              ))}
            {submissions.data && (
              <ProcessingPagination
                offset={offset}
                total={submissions.data.total}
                limit={PAGE_SIZE}
                onChange={setOffset}
              />
            )}
          </>
        ) : (
          <>
            {processing.error && (
              <ReadError message={processing.error} retry={processing.refresh} />
            )}
            {current?.models.length === 0 && (
              <Typography color="text.secondary">{m.nothingWaiting}</Typography>
            )}
            {current && current.models.length > 0 && (
              <PanelStack>
                {current.models.map((batch) => (
                  <BatchProgress key={batch.submission_id} batch={batch} />
                ))}
              </PanelStack>
            )}
          </>
        )}
      </Stack>
      {!history && failed.length > 0 && (
        <JobGroup title={m.needsAttention} jobs={failed} disabled={pending} retry={retry} />
      )}
      {!history && scheduled.length > 0 && (
        <JobGroup title={m.scheduledRetries} jobs={scheduled} disabled={pending} retry={retry} />
      )}
      {!history && current && (failed.length > 0 || scheduled.length > 0 || jobOffset > 0) && (
        <ProcessingPagination
          offset={jobOffset}
          total={current.jobs.total}
          limit={JOBS_PAGE_SIZE}
          onChange={setJobOffset}
        />
      )}
    </Stack>
  )
}

function BatchProgress({ batch }: { batch: Batch }) {
  const { total, finished } = totals(batch)
  return (
    <TranslationSurface>
      <Stack className={styles.progress}>
        <Stack className={styles.toolbar} direction="row">
          <Stack className={styles.totals} direction="row" spacing={1}>
            <Typography className={styles.count}>{batch.model}</Typography>
            <Typography variant="body2" color="text.secondary">
              {m.submittedAt.replace('{time}', dated(batch.submitted_at))}
            </Typography>
          </Stack>
          <Typography variant="body2">
            {m.finishedCount
              .replace('{finished}', String(finished))
              .replace('{total}', String(total))}
          </Typography>
        </Stack>
        <LinearProgress
          variant="determinate"
          aria-label={`${m.processing} · ${batch.model}`}
          value={total ? (finished / total) * 100 : 0}
          className={styles.bar}
        />
        <Stack className={styles.stages} direction="row">
          {stages.map((stage) => (
            <Stack className={styles.stage} key={stage} direction="row">
              <Box aria-hidden className={styles.dot} data-stage={stage} />
              <Typography variant="body2">
                {m.stageCount
                  .replace('{count}', String(batch.counts[stage] ?? 0))
                  .replace('{stage}', m[stage])}
              </Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </TranslationSurface>
  )
}

function JobGroup({
  title,
  jobs,
  disabled,
  retry,
}: {
  title: string
  jobs: Job[]
  disabled: boolean
  retry: (job: Job) => Promise<void>
}) {
  return (
    <Stack className={styles.jobs}>
      <Typography component="h2" variant="h6">
        {title}
      </Typography>
      <TranslationSurface>
        {jobs.map((job) => (
          <JobRow key={job.id} job={job} disabled={disabled} retry={retry} />
        ))}
      </TranslationSurface>
    </Stack>
  )
}

function JobRow({
  job,
  disabled,
  retry,
}: {
  job: Job
  disabled: boolean
  retry: (job: Job) => Promise<void>
}) {
  const locale =
    job.target_locale === 'cs' || job.target_locale === 'sv' || job.target_locale === 'en'
      ? job.target_locale
      : undefined
  const language = new Intl.DisplayNames(['en'], { type: 'language' })
  const label = language.of(job.target_locale) ?? job.target_locale
  const source = job.source_locale ? (language.of(job.source_locale) ?? job.source_locale) : null
  const stage = backoff(job) ? 'retry' : stages.find((key) => key === job.status)
  const reason = job.provider_outcome === 'uncertain' ? m.unknownOutcome : job.last_error
  const description =
    stage === 'retry'
      ? m.retryAt.replace('{reason}', reason ?? m.retry).replace('{time}', dated(job.available_at))
      : reason

  let Icon
  if (stage === 'failed') {
    Icon = IconAlertCircle
  } else if (stage === 'retry') {
    Icon = IconAlertTriangle
  }

  return (
    <Box className={styles.job}>
      <Stack className={styles.identity}>
        <Stack className={styles.metadata} direction="row">
          {locale && <LanguageIndicator locale={locale} />}
          <Typography className={styles.jobStatus}>
            {job.field_label ?? job.field_type ?? m.field}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            · {source ? m.direction.replace('{source}', source).replace('{target}', label) : label}
          </Typography>
        </Stack>
        <Stack className={styles.metadata} direction="row">
          {Icon && (
            <Box
              component={Icon}
              size={16}
              aria-hidden
              className={styles.statusIcon}
              data-stage={stage}
            />
          )}
          <Typography variant="body2" className={styles.state} data-stage={stage}>
            {stage ? m[stage] : job.status}
          </Typography>
          {description && (
            <Typography variant="body2" color="text.secondary" className={styles.description}>
              · {description}
            </Typography>
          )}
        </Stack>
      </Stack>
      {job.owner ? (
        <TranslationOwnerLink owner={job.owner} />
      ) : (
        <Typography variant="caption" color="text.secondary" className={styles.description}>
          {job.entity_id}
        </Typography>
      )}
      {job.retry_model && (
        <Button
          variant="outlined"
          disabled={disabled}
          onClick={() => void retry(job)}
          className={styles.retry}
        >
          {m.retryAction}
        </Button>
      )}
    </Box>
  )
}

function HistoryBatch({
  batch,
  disabled,
  retry,
}: {
  batch: Batch
  disabled: boolean
  retry: (job: Job) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api(
        `${ENDPOINT}?submission_id=${encodeURIComponent(batch.submission_id)}&limit=${String(JOBS_PAGE_SIZE)}&offset=${String(offset)}`,
        'GET',
        undefined,
        signal,
      )) as unknown as Processing,
    [batch.submission_id, offset],
  )
  const result = useTranslationPoll(open ? load : undefined)
  const { total } = totals(batch)
  const summary = [
    m.historySummary
      .replace('{submitted}', String(total))
      .replace('{completed}', String(batch.counts.succeeded ?? 0)),
    ...(['failed', 'superseded'] as const)
      .filter((stage) => batch.counts[stage])
      .map((stage) =>
        m.stageCount
          .replace('{count}', String(batch.counts[stage]))
          .replace('{stage}', m[stage].toLowerCase()),
      ),
  ].join(' · ')

  return (
    <Accordion
      expanded={open}
      onChange={(_, expanded) => {
        setOpen(expanded)
      }}
      disableGutters
      elevation={0}
      className={styles.batch}
    >
      <AccordionSummary expandIcon={<IconChevronDown size={16} />}>
        <Stack className={styles.history} direction={{ xs: 'column', sm: 'row' }}>
          <Typography className={styles.historyTitle}>{batch.model}</Typography>
          <Typography className={styles.historyTime} variant="body2" color="text.secondary">
            {dated(batch.submitted_at)}
          </Typography>
          <Typography variant="body2">{summary}</Typography>
        </Stack>
      </AccordionSummary>
      <AccordionDetails className={styles.details}>
        {result.error && <ReadError message={result.error} retry={result.refresh} />}
        {open &&
          result.data?.jobs.items.map((job) => (
            <JobRow key={job.id} job={job} disabled={disabled} retry={retry} />
          ))}
        {open && result.data && (
          <ProcessingPagination
            offset={offset}
            total={result.data.jobs.total}
            limit={JOBS_PAGE_SIZE}
            onChange={setOffset}
          />
        )}
      </AccordionDetails>
    </Accordion>
  )
}

function ProcessingPagination({
  offset,
  total,
  limit,
  onChange,
}: {
  offset: number
  total: number
  limit: number
  onChange: (offset: number) => void
}) {
  if (total <= limit && offset === 0) {
    return null
  }
  return (
    <Stack className={styles.pagination} direction="row">
      <Button
        variant="outlined"
        color="inherit"
        disabled={offset === 0}
        onClick={() => {
          onChange(Math.max(0, offset - limit))
        }}
      >
        {m.previous}
      </Button>
      <Button
        variant="outlined"
        disabled={offset + limit >= total}
        onClick={() => {
          onChange(offset + limit)
        }}
      >
        {m.next}
      </Button>
    </Stack>
  )
}
