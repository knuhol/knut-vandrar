'use client'

import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { Alert, Box, Button, Stack, Tab, Tabs, Typography } from '@mui/material'
import { IconAlertCircle, IconEye, IconEyeOff, IconAlertTriangle } from '@tabler/icons-react'
import type { FromSchema } from 'fets'

import { ShortcutButton } from './ShortcutButton'
import { EditingTextField } from './EditingTextField'
import {
  flagState,
  TranslationComparison,
  TranslationFlag,
  TranslationSourceText,
  useTranslationSourceVisibility,
} from './ManagedTranslationField'
import { TranslationPopover, useTranslationPopover } from './TranslationPopover'
import { TranslationStatusTransition } from './TranslationStatusTransition'
import { OperationStatus, PersistenceValidation } from './PersistenceControls'
import { useInitialAdminRead } from './AdminPage'
import { useExplicitFieldErrors } from './SectionSave'
import { ReadError } from './ReadError'
import { TranslationProcessing } from './TranslationProcessing'
import {
  adminTranslationTime,
  TranslationOwnerLink,
  TranslationSurface,
  TranslationWorkspaceHeading,
  translationWorkspaceSx,
} from './TranslationWorkspaceParts'
import { useTranslationPoll } from './useTranslationPoll'
import { useTranslationNormalization } from './useTranslationNormalization'
import { modelWarnings, useTranslationModels } from './useTranslationModels'
import { api, ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminTargetLocales } from '@/admin/locales'
import { adminHref } from '@/admin/routes'
import { commandEnterShortcut, isCommandEnter, submitSaveForm } from '@/admin/shortcuts'
import messages from '@/admin/messages/en.json'
import { record } from '@/admin/resources'
import {
  readTranslation,
  isMarkdownField,
  isTranslationRequired,
  normalizeTranslations,
  translationMessages as m,
  translationSubmissionFeedback,
  writeEditorialTranslations,
  writeTranslation,
  type TranslationAction,
  type TranslationSchema,
  type TranslationUnit,
  type NormalizedText,
  type TargetLocale,
} from '@/admin/managedTranslations'

const tabs = ['ai', 'manual', 'review', 'processing'] as const
type Workspace = (typeof tabs)[number]
type HumanQueue = 'manual' | 'review'
type Counts = FromSchema<TranslationSchema['EditorialCounts']>
type EditorialFocus = FromSchema<TranslationSchema['EditorialFocus']>
type EditorialItem = FromSchema<TranslationSchema['EditorialItem']>
type OtherTarget = NonNullable<EditorialFocus['other_target']>
type Submission = FromSchema<TranslationSchema['Submission']>
const labels = { ai: m.awaitingAi, manual: m.manual, review: m.review, processing: m.processing }

export function TranslationRequest({
  onDirtyChange,
}: { onDirtyChange?: (dirty: boolean) => void } = {}) {
  const workspace = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Workspace>('manual')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api('translations/editorial-counts', 'GET', undefined, signal)) as unknown as Counts,
    [],
  )
  const counts = useTranslationPoll(load)
  useInitialAdminRead({
    pending: !counts.data && !counts.error,
    error: counts.error,
    retry: counts.refresh,
  })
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
  return (
    <Stack ref={workspace} gap={3} sx={translationWorkspaceSx}>
      <TranslationWorkspaceHeading
        resource="translations"
        title={m.title}
        dirty={dirty}
        description={m.workspaceDescription}
      />
      <Tabs
        value={tab}
        aria-label={m.title}
        onChange={(_, next: Workspace) => {
          void selectTab(next)
        }}
        sx={{ borderBottom: 1, borderColor: 'divider' }}
      >
        {tabs.map((name) => {
          const count = name !== 'processing' && counts.data?.[name]
          const signal = name === 'processing' && counts.data?.processing_signal
          return (
            <Tab
              key={name}
              value={name}
              disabled={busy}
              id={`translations-tab-${name}`}
              aria-controls="translations-panel"
              label={
                <Stack direction="row" alignItems="center" gap={0.75}>
                  {labels[name]}
                  {typeof count === 'number' && (
                    <Box
                      component="span"
                      sx={{
                        px: 0.75,
                        minWidth: 20,
                        borderRadius: 0.5,
                        bgcolor:
                          name === tab
                            ? 'color-mix(in srgb, var(--mui-palette-primary-main) 15%, transparent)'
                            : 'action.hover',
                        color: count ? 'text.primary' : 'text.secondary',
                      }}
                    >
                      {count}
                    </Box>
                  )}
                  {signal && (
                    <Box
                      component={signal === 'error' ? IconAlertCircle : IconAlertTriangle}
                      size={16}
                      sx={{ color: signal === 'error' ? 'error.main' : 'warning.main' }}
                      aria-label={signal === 'error' ? m.needsAttention : m.scheduledRetries}
                    />
                  )}
                </Stack>
              }
            />
          )
        })}
      </Tabs>
      <Stack
        id="translations-panel"
        role="tabpanel"
        aria-labelledby={`translations-tab-${tab}`}
        gap={2}
      >
        {counts.error && (
          <Box inert={busy}>
            <ReadError message={counts.error} retry={counts.refresh} />
          </Box>
        )}
        {tab === 'ai' && (
          <AiTranslations
            counts={counts.data}
            busy={busy}
            onBusy={setBusy}
            refresh={counts.refresh}
          />
        )}
        {(tab === 'manual' || tab === 'review') && (
          <HumanTranslationQueue
            key={tab}
            workspace={workspace}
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

function AiTranslations({
  counts,
  busy,
  onBusy,
  refresh,
}: {
  counts?: Counts
  busy: boolean
  onBusy: (busy: boolean) => void
  refresh: () => void
}) {
  const catalog = useTranslationModels()
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>()
  const running = useRef(false)
  async function submit(model: string, count: number) {
    if (running.current || busy || catalog.error) {
      return
    }
    running.current = true
    setFeedback(undefined)
    let authorized = count
    let before: number | undefined
    try {
      while (authorized > 0) {
        const detail =
          before === undefined
            ? m.confirmModel
            : m.confirmExpanded.replace('{before}', String(before))
        if (
          !(await confirmAdmin(
            before === undefined ? 'submitTranslations' : 'reconfirmTranslations',
            detail.replaceAll('{count}', String(authorized)).replace('{model}', model),
            model,
            authorized,
          ))
        ) {
          break
        }
        try {
          onBusy(true)
          const result = (await api('translations/models/submit', 'POST', {
            model,
            confirm_paid: true,
            authorized_count: authorized,
          })) as unknown as Submission
          setFeedback({ text: translationSubmissionFeedback(result), error: false })
          refresh()
          break
        } catch (error) {
          const reason = error instanceof ApiError ? record(error.detail) : {}
          const revised = reason.eligible_count
          if (
            reason.code !== 'workload_expanded' ||
            typeof revised !== 'number' ||
            revised <= authorized
          ) {
            throw error
          }
          before = authorized
          authorized = revised
          refresh()
        } finally {
          onBusy(false)
        }
      }
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : messages.requestFailed,
        error: true,
      })
      refresh()
    } finally {
      running.current = false
    }
  }
  return (
    <Stack gap={1.5}>
      <Typography component="h2" variant="h6">
        {m.readyForAi}
      </Typography>
      {catalog.error && <ReadError message={catalog.error} retry={catalog.refresh} />}
      {counts &&
        (counts.models.length > 0 ? (
          <TranslationSurface>
            {counts.models.map(({ model, count }) => {
              const state = catalog.data?.models.find(({ id }) => id === model)
              const warnings = modelWarnings(state)
              return (
                <Box
                  key={model}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: {
                      xs: '1fr',
                      sm: 'minmax(144px, 0.3fr) minmax(0, 1fr) auto',
                    },
                    alignItems: 'center',
                    p: 1.25,
                    px: 2,
                    gap: 1,
                    '& + &': { borderTop: 1, borderColor: 'divider' },
                  }}
                >
                  <Stack gap={0.5} minWidth={0}>
                    <Typography fontWeight={500}>{model}</Typography>
                    {warnings.map((warning) => (
                      <Typography key={warning} variant="body2" color="warning.main">
                        {warning}
                      </Typography>
                    ))}
                    {warnings.length > 0 &&
                      state?.configurations.map(({ id, name }) => (
                        <Button
                          key={id}
                          size="small"
                          href={adminHref('translation-configurations', id)}
                          sx={{ alignSelf: 'start', textAlign: 'start' }}
                        >
                          {name}
                        </Button>
                      ))}
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {m.eligibleCount.replace('{count}', String(count))}
                  </Typography>
                  <Button
                    variant="contained"
                    disabled={
                      busy ||
                      Boolean(catalog.error) ||
                      state?.available !== true ||
                      !state.compatible
                    }
                    onClick={() => void submit(model, count)}
                    sx={{ justifySelf: 'start' }}
                  >
                    {m.submitModel.replace('{model}', model)}
                  </Button>
                </Box>
              )
            })}
          </TranslationSurface>
        ) : (
          <Typography color="text.secondary">{m.nothingWaiting}</Typography>
        ))}
      {feedback && <Alert severity={feedback.error ? 'error' : 'success'}>{feedback.text}</Alert>}
    </Stack>
  )
}

function HumanTranslationQueue({
  workspace,
  queue,
  onDirty,
  onBusy,
  refreshCounts,
}: {
  workspace: RefObject<HTMLDivElement | null>
  queue: HumanQueue
  onDirty: (dirty: boolean) => void
  onBusy: (busy: boolean) => void
  refreshCounts: () => void
}) {
  const [focus, setFocus] = useState<{
    key?: string
    retained?: EditorialItem
    beforeSave?: EditorialFocus
    advancing?: 'find' | 'open'
  }>({})
  const { key, advancing } = focus
  const wasAdvancing = useRef(false)
  const load = useCallback(
    async (signal: AbortSignal) => ({
      key,
      advancing,
      page: (await api(
        `translations/editorial/${queue}${key ? `?focus=${encodeURIComponent(key)}` : ''}`,
        'GET',
        undefined,
        signal,
      )) as unknown as EditorialFocus,
    }),
    [queue, key, advancing],
  )
  const result = useTranslationPoll(load)
  const page =
    result.data?.key === key && result.data?.advancing === advancing ? result.data?.page : undefined
  const latest = page?.item
  useInitialAdminRead({
    pending: (!page || (!latest && Boolean(page.next || page.previous))) && !result.error,
    error: result.error,
    retry: result.refresh,
  })
  if (page && advancing === 'find') {
    const next = page.next ?? page.previous
    setFocus(
      next
        ? { ...focus, key: next, advancing: 'open' }
        : { key: latest?.key, retained: latest ?? undefined },
    )
  } else if (
    page &&
    !latest &&
    (advancing === 'open' || !focus.retained) &&
    (page.next || page.previous)
  ) {
    setFocus({ ...focus, key: page.next ?? page.previous ?? undefined })
  } else if (page && (advancing === 'open' || (latest && latest !== focus.retained))) {
    setFocus({ key: latest?.key, retained: latest ?? undefined })
  }
  useEffect(() => {
    if (advancing) {
      onBusy(!result.error)
    } else if (wasAdvancing.current) {
      onBusy(false)
    }
    wasAdvancing.current = Boolean(advancing)
  }, [advancing, onBusy, result.error])
  const view =
    (advancing && focus.beforeSave) ??
    page ??
    (result.data?.page.item?.key === key ? result.data?.page : undefined)
  const item = (advancing ? focus.retained : latest) ?? focus.retained
  function navigate(next?: string) {
    setFocus({ key: next })
    onDirty(false)
  }
  return (
    <>
      {result.error && <ReadError message={result.error} retry={result.refresh} />}
      {item ? (
        <HumanTranslationItem
          key={item.key}
          workspace={workspace}
          item={item}
          other={view?.other_target ?? undefined}
          position={view?.position ?? undefined}
          total={view?.total ?? 0}
          previous={view?.previous ?? undefined}
          next={view?.next ?? undefined}
          pendingMembership={!page && !view}
          advancing={Boolean(advancing && !result.error)}
          resolved={Boolean((advancing && result.error) || (!advancing && page && !latest))}
          onDirty={onDirty}
          onBusy={onBusy}
          navigate={navigate}
          refresh={result.refresh}
          onSaved={() => {
            refreshCounts()
            setFocus({ key: item.key, retained: item, beforeSave: view, advancing: 'find' })
            onDirty(false)
          }}
        />
      ) : (
        page && <Typography color="text.secondary">{m.nothingWaiting}</Typography>
      )}
    </>
  )
}

type EditorialDraft = { unit: TranslationUnit; value: string }
type EditorialChange = { unit: TranslationUnit; action: TranslationAction; value: string | null }

function sameContext(a: TranslationUnit, b: TranslationUnit) {
  return (
    a.source_fingerprint === b.source_fingerprint &&
    a.source_revision === b.source_revision &&
    a.target_revision === b.target_revision
  )
}

function translationDrafts(item: EditorialItem, other?: OtherTarget) {
  const drafts: Partial<Record<TargetLocale, EditorialDraft>> = {}
  for (const unit of other ? [item, other] : [item]) {
    if (unit.availability !== 'not_applicable') {
      drafts[unit.locale] = {
        unit: {
          ...unit,
          locale_enabled: unit.locale_enabled ?? true,
          missing_policy: unit.missing_policy ?? 'optional',
          protection_locked: unit.protection_locked ?? false,
        },
        value: unit.target ?? '',
      }
    }
  }
  return drafts
}

function editorialAction(
  { unit, value }: EditorialDraft,
  normalized?: NormalizedText,
): EditorialChange | undefined {
  if (unit.protection_locked) {
    return undefined
  }
  if (value !== (unit.target ?? '')) {
    return normalized?.action
      ? {
          unit,
          action: normalized.action,
          value: normalized.action === 'save' ? normalized.value : null,
        }
      : undefined
  }
  if (unit.freshness === 'outdated') {
    return { unit, action: 'promote', value: null }
  }
  if (unit.freshness === 'current' && !unit.approved && !unit.retranslation_requested) {
    return { unit, action: 'approve', value: null }
  }
  return undefined
}

function anticipatedUnit(unit: TranslationUnit, action?: TranslationAction): TranslationUnit {
  if (!action) {
    return unit
  }
  return {
    ...unit,
    availability: 'available',
    freshness: 'current',
    approved: true,
    protected: action === 'save' || unit.protected,
    retranslation_requested: action !== 'save' && unit.retranslation_requested,
    processing: null,
    failure: null,
  }
}

function preventImplicitEditorialSave(event: KeyboardEvent<HTMLFormElement>) {
  const target = event.target
  if (
    event.key === 'Enter' &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.nativeEvent.isComposing &&
    target instanceof HTMLInputElement &&
    target.type === 'text' &&
    target.form === event.currentTarget
  ) {
    event.preventDefault()
  }
}

function HumanTranslationItem({
  workspace,
  item,
  other,
  position,
  total,
  previous,
  next,
  resolved,
  pendingMembership,
  advancing,
  refresh,
  onDirty,
  onBusy,
  navigate,
  onSaved,
}: {
  workspace: RefObject<HTMLDivElement | null>
  item: EditorialItem
  other?: OtherTarget
  position?: number
  total: number
  previous?: string
  next?: string
  resolved: boolean
  pendingMembership: boolean
  advancing: boolean
  refresh: () => void
  onDirty: (dirty: boolean) => void
  onBusy: (busy: boolean) => void
  navigate: (key?: string) => void
  onSaved: () => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors(undefined, form)
  const [drafts, setDrafts] = useState(() => translationDrafts(item, other))
  const changeDraft = useCallback((locale: TargetLocale, value: string) => {
    setDrafts((old) => {
      const draft = old[locale]
      return draft ? { ...old, [locale]: { ...draft, value } } : old
    })
  }, [])
  const [seen, setSeen] = useState({ item, other })
  const [visible, toggle] = useTranslationSourceVisibility()
  const [operation, setOperation] = useState<'save' | 'contextual'>()
  const busy = operation !== undefined
  const [error, setError] = useState('')
  const [changed, setChanged] = useState(false)
  const writing = useRef(false)
  const { menu, popupId, cancelClose, closeMenu, scheduleClose, openMenu } = useTranslationPopover()

  const candidates = adminTargetLocales.flatMap((locale) => {
    const draft = drafts[locale]
    return draft ? [draft] : []
  })
  const czech = drafts.cs
  const swedish = drafts.sv
  const normalized = {
    cs: useTranslationNormalization(
      item.field_type,
      czech?.value ?? '',
      czech?.unit.target ?? null,
      item.owner_id,
      'cs',
    ),
    sv: useTranslationNormalization(
      item.field_type,
      swedish?.value ?? '',
      swedish?.unit.target ?? null,
      item.owner_id,
      'sv',
    ),
  }
  const dirty = candidates.some(({ unit, value }) => value !== (unit.target ?? ''))
  if (item !== seen.item || other !== seen.other) {
    setSeen({ item, other })
    const incoming = translationDrafts(item, other)
    let conflict = false
    for (const locale of adminTargetLocales) {
      const current = drafts[locale]
      if (current && current.value !== (current.unit.target ?? '')) {
        const saved = incoming[locale]
        conflict ||= !saved || !sameContext(current.unit, saved.unit)
        incoming[locale] = current
      }
    }
    setDrafts(incoming)
    if (conflict) {
      setChanged(true)
      setError(m.conflict)
    }
  }

  const changes = candidates.flatMap((draft) => {
    const change = editorialAction(draft, normalized[draft.unit.locale])
    return change ? [change] : []
  })
  const blocked = candidates.some(
    ({ unit, value }) => value !== (unit.target ?? '') && unit.protection_locked,
  )
  const frozen = busy || advancing
  const locked = frozen || changed || resolved || pendingMembership
  const selection = menu && drafts[menu.locale]
  const handleSaveShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const target = event.target
    const scope = workspace.current
    // Clicking an unfocusable part of the workspace leaves focus on the document body.
    if (
      !isCommandEnter(event) ||
      !form.current ||
      !scope ||
      !(target instanceof HTMLElement) ||
      (target !== document.body && !scope.contains(target)) ||
      locked ||
      menu ||
      target.closest(
        'select, [role="combobox"], [role="listbox"], [role="menu"], [role="dialog"]',
      ) ||
      scope.closest('[aria-hidden="true"], [inert]') ||
      document.querySelector('dialog[open], [aria-modal="true"]:not([aria-hidden="true"])')
    ) {
      return
    }

    submitSaveForm(form.current, event)
  })
  useEffect(() => {
    function handleKey(event: globalThis.KeyboardEvent) {
      handleSaveShortcut(event)
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
    }
  }, [])
  useEffect(() => {
    onDirty(dirty)
    return () => {
      onDirty(false)
    }
  }, [onDirty, dirty])

  function accept(units: TranslationUnit[], preserveInput: boolean) {
    setDrafts((old) => {
      const result = { ...old }
      for (const unit of units) {
        const previous = old[unit.locale]
        const pending = previous && previous.value !== (previous.unit.target ?? '')
        result[unit.locale] = {
          unit,
          value: preserveInput && pending ? previous.value : (unit.target ?? ''),
        }
      }
      return result
    })
  }

  async function persist(operation: () => Promise<void | false>, advance = false) {
    if (writing.current) {
      return
    }
    writing.current = true
    setOperation(advance ? 'save' : 'contextual')
    onBusy(true)
    setError('')
    let completed = false
    try {
      completed = (await operation()) !== false
    } catch (error_) {
      if (error_ instanceof ApiError && error_.status === 412) {
        setError(m.conflict)
        setChanged(true)
        refresh()
      } else {
        setError(error_ instanceof Error ? error_.message : messages.saveFailed)
      }
    } finally {
      writing.current = false
      setOperation(undefined)
      if (!advance || !completed) {
        onBusy(false)
      }
    }
  }

  async function saveAndNext() {
    if (locked || blocked || (!dirty && changes.length === 0)) {
      return
    }
    closeMenu(false)
    await persist(async () => {
      const edited = candidates.filter(({ unit, value }) => value !== (unit.target ?? ''))
      const verified =
        edited.length > 0
          ? await normalizeTranslations(
              edited.map(({ unit, value }) => ({
                field_type: unit.field_type,
                owner_id: unit.owner_id,
                locale: unit.locale,
                value,
              })),
            )
          : []
      const issues = edited.flatMap(({ unit }, index) =>
        verified[index]?.empty ? [{ path: [unit.locale], message: m.editorialTextRequired }] : [],
      )
      validation.assign(issues, true)
      if (issues.length > 0) {
        return false
      }
      const actual = Object.fromEntries(
        edited.map(({ unit }, index) => [unit.locale, verified[index]]),
      )
      const validated = candidates.flatMap((draft) => {
        const change = editorialAction(draft, actual[draft.unit.locale])
        return change ? [change] : []
      })
      if (validated.length === 0) {
        throw new Error(m.editorialTransitionMissing)
      }
      const saved = await writeEditorialTranslations(item, validated)
      if (
        validated.some(({ unit, action, value }) => {
          const persisted = saved.find((result) => result.locale === unit.locale)
          const expected = anticipatedUnit(unit, action)
          return (
            !persisted ||
            persisted.target !== (action === 'save' ? value : unit.target) ||
            persisted.freshness !== expected.freshness ||
            persisted.approved !== expected.approved ||
            persisted.protected !== expected.protected ||
            persisted.retranslation_requested !== expected.retranslation_requested
          )
        })
      ) {
        refresh()
        throw new Error(m.editorialTransitionMissing)
      }
      accept(saved, false)
      onSaved()
    }, true)
  }

  async function act(unit: TranslationUnit, action: TranslationAction) {
    if (locked) {
      return
    }
    await persist(async () => {
      accept([await writeTranslation(unit, action)], true)
      refresh()
    })
  }

  async function reload() {
    await persist(async () => {
      const latest = (await readTranslation(item.field_type, item.owner_id)).filter(
        (unit) => unit.availability !== 'not_applicable',
      )
      if (latest.length === 0) {
        setError(m.sourceRemoved)
        return
      }
      accept(latest, true)
      setChanged(false)
      refresh()
    })
  }

  async function leave(key?: string) {
    if (!frozen && (!dirty || (await confirmAdmin('discard', m.unsaved)))) {
      navigate(key)
    }
  }

  return (
    <TranslationSurface>
      {(operation === 'save' || advancing) && (
        <Box sx={{ px: 2.5, pt: 2.5 }}>
          <OperationStatus label={m.savingAndAdvancing} />
        </Box>
      )}
      <Stack
        component="form"
        ref={form}
        gap={2}
        sx={{ p: 2.5 }}
        noValidate
        inert={frozen}
        aria-busy={frozen}
        onKeyDown={preventImplicitEditorialSave}
        onSubmit={(event) => {
          event.preventDefault()
          void saveAndNext()
        }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          gap={1}
          justifyContent="space-between"
          alignItems={{ xs: 'stretch', sm: 'start' }}
        >
          <Stack gap={1.25} minWidth={0}>
            <Typography component="h2" variant="h6">
              {item.label}
            </Typography>
            <TranslationOwnerLink owner={item.owner} />
          </Stack>
          <Stack
            direction={{ xs: 'row', sm: 'column' }}
            justifyContent="space-between"
            alignItems={{ xs: 'center', sm: 'end' }}
            alignSelf={{ xs: 'stretch', sm: 'start' }}
            gap={0.75}
          >
            {position && (
              <Typography variant="body2" color="text.secondary">
                {m.itemPosition
                  .replace('{position}', String(position))
                  .replace('{total}', String(total))}
              </Typography>
            )}
            {item.long && (
              <Button
                color="inherit"
                startIcon={visible ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                disabled={frozen}
                onClick={toggle}
              >
                {visible ? m.hideSource : m.showSource}
              </Button>
            )}
          </Stack>
        </Stack>
        <TranslationComparison
          visible={!item.long || visible}
          source={
            <Stack gap={0.5}>
              <Stack direction="row" gap={0.5} alignItems="center">
                <TranslationFlag locale="en" compact />
                <Typography color="text.secondary" variant="body2">
                  {m.source}
                </Typography>
              </Stack>
              <TranslationSourceText value={item.source ?? ''} long={item.long} />
              <LastTextChange date={item.source_changed_at} source />
            </Stack>
          }
          target={
            <Stack gap={2}>
              {adminTargetLocales.map((locale) => {
                const draft = drafts[locale]
                if (!draft) {
                  return null
                }
                const change = changes.find((entry) => entry.unit.locale === locale)
                return (
                  <ReviewTarget
                    key={locale}
                    draft={draft}
                    disabled={frozen}
                    forecastAction={blocked ? undefined : change?.action}
                    popupId={menu?.locale === locale ? popupId : undefined}
                    openMenu={frozen ? undefined : openMenu}
                    scheduleClose={scheduleClose}
                    error={validation.issues[locale]}
                    onChange={(language, value) => {
                      validation.clear(language)
                      changeDraft(language, value)
                    }}
                  />
                )
              })}
            </Stack>
          }
        />
        {resolved && <Alert severity="info">{m.queueMoved}</Alert>}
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
        <Stack direction="row" justifyContent="space-between" gap={1.5} flexWrap="wrap">
          <Stack direction="row" gap={1.5} alignItems="center" flexWrap="wrap">
            <ShortcutButton
              shortcut={commandEnterShortcut}
              type="submit"
              variant="contained"
              disabled={locked || blocked || (!dirty && changes.length === 0)}
            >
              {m.saveAndNext}
            </ShortcutButton>
            {validation.invalid && <PersistenceValidation />}
          </Stack>
          <Stack direction="row" gap={1}>
            <Button
              variant="outlined"
              color="inherit"
              disabled={frozen || !previous}
              onClick={() => void leave(previous)}
            >
              {m.previous}
            </Button>
            <Button
              variant="outlined"
              title={m.skip}
              disabled={frozen || (!next && !resolved && total < 2)}
              onClick={() => void leave(next)}
            >
              {m.next}
            </Button>
          </Stack>
        </Stack>
      </Stack>
      <TranslationPopover
        popup={frozen ? undefined : menu}
        id={popupId}
        unit={selection?.unit}
        pending={locked}
        status={flagState(selection?.unit)}
        close={closeMenu}
        hovered={cancelClose}
        left={scheduleClose}
        onAction={(action) => {
          if (selection) {
            void act(selection.unit, action)
          }
        }}
      />
    </TranslationSurface>
  )
}

const ReviewTarget = memo(function ReviewTarget({
  draft: { unit, value },
  forecastAction,
  popupId,
  openMenu,
  scheduleClose,
  disabled,
  error,
  onChange,
}: {
  draft: EditorialDraft
  forecastAction?: TranslationAction
  popupId?: string
  openMenu?: ReturnType<typeof useTranslationPopover>['openMenu']
  scheduleClose: () => void
  disabled: boolean
  error?: string
  onChange: (locale: TargetLocale, value: string) => void
}) {
  const locale = messages.galleryLanguages[unit.locale]
  const saved = flagState(unit)
  const forecast = anticipatedUnit(unit, forecastAction)
  const anticipated = flagState(forecast)
  return (
    <Stack gap={0.5}>
      <TranslationStatusTransition
        saved={{
          status: saved?.label ?? m.currentAndApproved,
          flag: (
            <TranslationFlag
              compact
              locale={unit.locale}
              item={unit}
              popupId={popupId}
              onOpen={
                openMenu
                  ? (anchor, focus) => {
                      openMenu(anchor, unit.locale, focus)
                    }
                  : undefined
              }
              onLeave={scheduleClose}
            />
          ),
        }}
        anticipated={{
          status: anticipated?.label ?? m.currentAndApproved,
          flag: <TranslationFlag locale={unit.locale} item={forecast} compact />,
        }}
      />
      <EditingTextField
        data-field={unit.locale}
        error={Boolean(error)}
        helperText={error}
        fullWidth
        disabled={disabled}
        multiline={unit.long}
        markdown={unit.long && isMarkdownField(unit.field_type)}
        minRows={unit.long ? 4 : undefined}
        maxRows={unit.long ? 8 : undefined}
        value={value}
        onChange={(event) => {
          onChange(unit.locale, event.target.value)
        }}
        slotProps={{
          htmlInput: {
            'aria-label': locale,
            'aria-required': isTranslationRequired(unit) || undefined,
            lang: unit.locale,
          },
        }}
      />
      <LastTextChange date={unit.target_changed_at} />
    </Stack>
  )
})

function LastTextChange({ date, source }: { date?: string | null; source?: boolean }) {
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      component={date ? 'time' : 'span'}
      dateTime={date ?? undefined}
    >
      {source ? m.sourceLastChanged : m.lastTextChange} ·{' '}
      {date ? adminTranslationTime.format(new Date(date)) : m.unknownChangeTime}
    </Typography>
  )
}
