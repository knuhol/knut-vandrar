'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, LinearProgress, Stack, Tab, Tabs, Typography } from '@mui/material'
import { Eye, EyeOff } from 'lucide-react'
import type { FromSchema } from 'fets'
import { Panel } from './EditorPanels'
import { EditingTextField } from './HikeWorkspace/EditingTextField'
import { LanguageIndicator } from './LanguageIndicator'
import { TranslationComparison, useTranslationSourceVisibility } from './ManagedTranslationField'
import { ReadError } from './ReadError'
import { useEditorRead } from './useEditorRead'
import { api, ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminHref } from '@/admin/routes'
import { saveFormShortcut } from '@/admin/shortcuts'
import messages from '@/admin/messages/en.json'
import {
  readTranslation,
  translationChanged,
  translationMessages as m,
  writeTranslation,
  type TranslationAction,
  type TranslationSchema,
} from '@/admin/managedTranslations'

const tabs = ['ai', 'manual', 'review', 'processing'] as const
type Workspace = (typeof tabs)[number]
type HumanQueue = 'manual' | 'review'
type Counts = FromSchema<TranslationSchema['EditorialCounts']>
type EditorialItem = FromSchema<TranslationSchema['EditorialItem']>
type Processing = FromSchema<TranslationSchema['ProcessingRead']>
const processingStates = [
  'queued',
  'running',
  'retry',
  'succeeded',
  'failed',
  'superseded',
] as const
const ownerResources: Record<string, string> = {
  hike: 'hikes',
  hike_geographic_label: 'hikes',
  location: 'locations',
  region: 'regions',
  achievement: 'achievements',
  photo: 'photos',
}

function ownerHref(item: EditorialItem) {
  const resource = ownerResources[item.owner_type]
  if (item.hike_id) {
    return adminHref('hikes', item.hike_id, resource, item.owner_id)
  }
  return (
    adminHref(resource, item.owner_id) +
    (item.owner_type === 'hike_geographic_label' ? '#geography' : '')
  )
}

function useTranslationPoll<T>(load: (signal: AbortSignal) => Promise<T>) {
  const result = useEditorRead(load)
  const refresh = useRef(result.refresh)
  useEffect(() => {
    refresh.current = result.refresh
  }, [result.refresh])
  useEffect(() => {
    const update = () => {
      refresh.current()
    }
    const timer = window.setInterval(update, 3500)
    window.addEventListener(translationChanged, update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(translationChanged, update)
    }
  }, [])
  return result
}

export function TranslationRequest({
  onDirtyChange,
}: { onDirtyChange?: (dirty: boolean) => void } = {}) {
  const [tab, setTab] = useState<Workspace>('ai')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>()
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api('translations/editorial-counts', 'GET', undefined, signal)) as unknown as Counts,
    [],
  )
  const counts = useTranslationPoll(load)
  useEffect(() => {
    onDirtyChange?.(dirty || busy)
    return () => onDirtyChange?.(false)
  }, [dirty, busy, onDirtyChange])

  async function selectTab(next: Workspace) {
    if (busy || (dirty && !(await confirmAdmin('discard', m.unsaved)))) {
      return
    }
    setDirty(false)
    setTab(next)
  }

  async function submitModel(model: string, count: number) {
    if (
      busy ||
      !(await confirmAdmin(
        'paid',
        m.confirmModel.replace('{count}', String(count)).replace('{model}', model),
      ))
    ) {
      return
    }
    setBusy(true)
    setFeedback(undefined)
    try {
      const result = (await api('translations/models/submit', 'POST', {
        model,
        confirm_paid: true,
      })) as unknown as { queued: number }
      setFeedback({
        text: m.requestsQueued.replace('{count}', String(result.queued)),
        error: false,
      })
      counts.refresh()
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : messages.requestFailed,
        error: true,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack gap={2}>
      <Typography component="h1" variant="h5">
        {m.title}
      </Typography>
      <Tabs
        value={tab}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        aria-label={m.title}
        onChange={(_, next: Workspace) => {
          void selectTab(next)
        }}
      >
        {tabs.map((key) => {
          const label = key === 'ai' ? m.awaitingAi : m[key]
          return (
            <Tab
              key={key}
              value={key}
              id={`translations-tab-${key}`}
              aria-controls="translation-tab-panel"
              label={
                key !== 'processing' && counts.data
                  ? `${label} (${String(counts.data[key])})`
                  : label
              }
            />
          )
        })}
      </Tabs>
      {counts.error && <ReadError message={counts.error} retry={counts.refresh} />}
      <Stack
        role="tabpanel"
        id="translation-tab-panel"
        aria-labelledby={`translations-tab-${tab}`}
        gap={2}
      >
        {tab === 'ai' && (
          <>
            <Typography color="text.secondary">{m.creditUnavailable}</Typography>
            {counts.data?.models.map(({ model, count }) => (
              <Panel key={model} title={model}>
                <Stack
                  direction="row"
                  flexWrap="wrap"
                  gap={2}
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <Typography>{m.resultCount.replace('{count}', String(count))}</Typography>
                  <Button
                    variant="contained"
                    disabled={busy}
                    onClick={() => void submitModel(model, count)}
                  >
                    {m.submitModel.replace('{model}', model)}
                  </Button>
                </Stack>
              </Panel>
            ))}
            {counts.data?.models.length === 0 && <Typography>{m.nothingWaiting}</Typography>}
            {feedback && (
              <Alert severity={feedback.error ? 'error' : 'success'}>{feedback.text}</Alert>
            )}
          </>
        )}
        {(tab === 'manual' || tab === 'review') && (
          <HumanTranslationQueue
            key={tab}
            queue={tab}
            onDirty={setDirty}
            onBusy={setBusy}
            refreshCounts={counts.refresh}
          />
        )}
        {tab === 'processing' && (
          <TranslationProcessing onBusy={setBusy} refreshCounts={counts.refresh} />
        )}
      </Stack>
    </Stack>
  )
}

type EditorialPage = { items: EditorialItem[]; total: number }

function HumanTranslationQueue({
  queue,
  onDirty,
  onBusy,
  refreshCounts,
}: {
  queue: HumanQueue
  onDirty: (dirty: boolean) => void
  onBusy: (busy: boolean) => void
  refreshCounts: () => void
}) {
  const [index, setIndex] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback(
    async (signal: AbortSignal) => ({
      index,
      revision,
      page: (await api(
        `translations/editorial/${queue}?limit=1&offset=${String(index)}`,
        'GET',
        undefined,
        signal,
      )) as unknown as EditorialPage,
    }),
    [queue, index, revision],
  )
  const result = useEditorRead(load)
  const page =
    result.data?.index === index && result.data.revision === revision ? result.data.page : undefined
  const item = page?.items.at(0)

  function navigate(position: number) {
    setIndex(position)
    setRevision((n) => n + 1)
    onDirty(false)
  }

  if (result.error) {
    return <ReadError message={result.error} retry={result.refresh} />
  }
  if (!item || !page) {
    return page ? (
      <Typography>{m.nothingWaiting}</Typography>
    ) : (
      <Typography role="status">{m.loading}</Typography>
    )
  }
  return (
    <HumanTranslationItem
      key={`${item.field_type}:${item.owner_id}:${item.locale}`}
      item={item}
      queue={queue}
      index={index}
      total={page.total}
      onDirty={onDirty}
      onBusy={onBusy}
      navigate={navigate}
      onSaved={() => {
        refreshCounts()
        navigate(Math.min(index, Math.max(0, page.total - 2)))
      }}
    />
  )
}

function HumanTranslationItem({
  item,
  queue,
  index,
  total,
  onDirty,
  onBusy,
  navigate,
  onSaved,
}: {
  item: EditorialItem
  queue: HumanQueue
  index: number
  total: number
  onDirty: (dirty: boolean) => void
  onBusy: (busy: boolean) => void
  navigate: (position: number) => void
  onSaved: () => void
}) {
  const [baseline, setBaseline] = useState(item)
  const [target, setTarget] = useState(item.target ?? '')
  const [visible, toggle] = useTranslationSourceVisibility()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [changed, setChanged] = useState(false)
  const [resolved, setResolved] = useState(false)
  const dirty = target !== (baseline.target ?? '')
  const action: TranslationAction =
    dirty || !baseline.target
      ? 'save'
      : queue === 'review' && baseline.freshness === 'current'
        ? 'approve'
        : 'promote'
  const primary = m.andNext.replace('{action}', action === 'save' ? messages.save : m[action])
  useEffect(() => {
    onDirty(dirty)
    return () => {
      onDirty(false)
    }
  }, [onDirty, dirty])

  async function act(next: TranslationAction) {
    if (busy || changed || resolved) {
      return
    }
    setBusy(true)
    onBusy(true)
    setError('')
    try {
      await writeTranslation(baseline, next, next === 'save' ? target : null)
      onSaved()
    } catch (error_) {
      if (error_ instanceof ApiError && error_.status === 412) {
        setError(m.conflict)
        setChanged(true)
      } else {
        setError(error_ instanceof Error ? error_.message : messages.saveFailed)
      }
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  async function reload() {
    if (busy) {
      return
    }
    setBusy(true)
    onBusy(true)
    try {
      const latest = (await readTranslation(item.field_type, item.owner_id)).find(
        (candidate) => candidate.locale === item.locale,
      )
      if (!latest || latest.availability === 'not_applicable') {
        setResolved(true)
        setError(m.sourceRemoved)
      } else {
        setBaseline({ ...baseline, ...latest })
        setError('')
      }
      setChanged(false)
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.loadFailed)
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  async function leave(position: number) {
    if (busy || (dirty && !(await confirmAdmin('discard', m.unsaved)))) {
      return
    }
    navigate(position)
  }

  return (
    <Panel title={item.owner_title}>
      <Stack
        component="form"
        gap={2}
        noValidate
        onKeyDown={saveFormShortcut}
        onSubmit={(event) => {
          event.preventDefault()
          void act(action)
        }}
      >
        <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
          <Typography>{item.label}</Typography>
          <LanguageIndicator locale={item.locale} />
          <Button href={ownerHref(item)}>{m.viewOwner}</Button>
          {item.long && (
            <Button onClick={toggle} startIcon={visible ? <EyeOff size={17} /> : <Eye size={17} />}>
              {visible ? m.hideSource : m.showSource}
            </Button>
          )}
        </Stack>
        <TranslationComparison
          visible={!item.long || visible}
          source={
            <EditingTextField
              label={m.source}
              fullWidth
              value={baseline.source || ''}
              multiline={item.long}
              minRows={item.long ? 4 : undefined}
              slotProps={{ input: { readOnly: true } }}
            />
          }
          target={
            <EditingTextField
              label={messages.galleryLanguages[item.locale]}
              fullWidth
              value={target}
              multiline={item.long}
              minRows={item.long ? 4 : undefined}
              onChange={(event) => {
                setTarget(event.target.value)
              }}
            />
          }
        />
        {error && (
          <Alert
            severity="error"
            action={
              changed ? (
                <Button onClick={() => void reload()} disabled={busy}>
                  {m.loadSavedVersion}
                </Button>
              ) : undefined
            }
          >
            {error}
          </Alert>
        )}
        <Stack direction="row" flexWrap="wrap" gap={1}>
          <Button
            type="submit"
            variant="contained"
            disabled={busy || changed || resolved || (action === 'save' && !target.trim())}
          >
            {primary}
          </Button>
          {queue === 'manual' &&
            !dirty &&
            baseline.protected &&
            baseline.configuration_id &&
            baseline.freshness === 'outdated' && (
              <Button
                variant="outlined"
                disabled={busy || changed || resolved}
                onClick={() => void act('remove_protection')}
              >
                {m.andNext.replace('{action}', m.remove_protection)}
              </Button>
            )}
          <Button disabled={busy || index === 0} onClick={() => void leave(index - 1)}>
            {m.previous}
          </Button>
          <Button disabled={busy || index + 1 >= total} onClick={() => void leave(index + 1)}>
            {m.next}
          </Button>
          <Button disabled={busy} onClick={() => void leave((index + 1) % total)}>
            {m.skip}
          </Button>
        </Stack>
      </Stack>
    </Panel>
  )
}

function TranslationProcessing({
  onBusy,
  refreshCounts,
}: {
  onBusy: (busy: boolean) => void
  refreshCounts: () => void
}) {
  const [offset, setOffset] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api(
        `translations/processing?offset=${String(offset)}`,
        'GET',
        undefined,
        signal,
      )) as unknown as Processing,
    [offset],
  )
  const processing = useTranslationPoll(load)

  async function retry(id: string, model: string) {
    if (pending || !(await confirmAdmin('paid', m.confirmRetry.replace('{model}', model)))) {
      return
    }
    setPending(true)
    onBusy(true)
    setError('')
    try {
      await api(`translations/processing/${id}/retry`, 'POST', { model, confirm_paid: true })
      refreshCounts()
      processing.refresh()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.requestFailed)
    } finally {
      setPending(false)
      onBusy(false)
    }
  }
  const data = processing.data
  return (
    <Stack gap={2}>
      {processing.error && <ReadError message={processing.error} retry={processing.refresh} />}
      {error && <Alert severity="error">{error}</Alert>}
      {data?.models.length === 0 && <Typography>{m.nothingWaiting}</Typography>}
      {data?.models.map(({ model, counts }) => {
        const stages = new Map(Object.entries(counts))
        const total = [...stages.values()].reduce((sum, count) => sum + count, 0)
        const finished =
          (stages.get('succeeded') ?? 0) +
          (stages.get('superseded') ?? 0) +
          (stages.get('failed') ?? 0)
        return (
          <Panel key={model ?? 'legacy'} title={model || m.legacyModel}>
            <Stack gap={1.5}>
              <Typography>
                {m.submitted} · {total}
              </Typography>
              <LinearProgress
                variant="determinate"
                aria-label={`${m.processing} · ${model ?? m.legacyModel}`}
                value={total ? (finished / total) * 100 : 0}
              />
              <Stack direction="row" flexWrap="wrap" gap={2}>
                {processingStates.map((status) => (
                  <Typography key={status} variant="body2">
                    {m[status]} · {stages.get(status) ?? 0}
                  </Typography>
                ))}
              </Stack>
              {data.jobs.items
                .filter((job) => job.model === model)
                .map((job) => {
                  const retryModel = job.retry_model
                  const status = processingStates.find((stage) => stage === job.status)
                  const locale = job.target_locale
                  const backoff =
                    status === 'queued' &&
                    job.attempts > 0 &&
                    Date.parse(job.available_at) > Date.now()
                  return (
                    <Stack
                      key={job.id}
                      direction={{ xs: 'column', sm: 'row' }}
                      gap={1}
                      justifyContent="space-between"
                      sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}
                    >
                      <Box>
                        <Typography>
                          {job.field_type ?? m.legacyModel} ·{' '}
                          {locale === 'sv' || locale === 'cs'
                            ? messages.galleryLanguages[locale]
                            : locale}
                        </Typography>
                        <Typography
                          color={job.status === 'failed' ? 'error' : 'text.secondary'}
                          variant="body2"
                        >
                          {backoff
                            ? `${m.retry} · ${new Date(job.available_at).toLocaleString()}`
                            : status
                              ? m[status]
                              : job.status}
                          {job.last_error ? ` · ${job.last_error}` : ''}
                        </Typography>
                      </Box>
                      {retryModel && (
                        <Button
                          variant="outlined"
                          disabled={pending}
                          onClick={() => void retry(job.id, retryModel)}
                        >
                          {m.retryWith.replace('{model}', retryModel)}
                        </Button>
                      )}
                    </Stack>
                  )
                })}
            </Stack>
          </Panel>
        )
      })}
      {data && data.jobs.total > data.jobs.limit && (
        <Stack direction="row" gap={1}>
          <Button
            disabled={offset === 0}
            onClick={() => {
              setOffset(Math.max(0, offset - data.jobs.limit))
            }}
          >
            {m.previous}
          </Button>
          <Button
            disabled={offset + data.jobs.limit >= data.jobs.total}
            onClick={() => {
              setOffset(offset + data.jobs.limit)
            }}
          >
            {m.next}
          </Button>
        </Stack>
      )}
    </Stack>
  )
}
