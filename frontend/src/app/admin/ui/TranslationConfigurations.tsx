'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  IconButton,
  Link,
  ListItemButton,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { IconChevronDown, IconChevronRight, IconPlus, IconTrash } from '@tabler/icons-react'
import type { FromSchema } from 'fets'
import { useAdminNavigate } from './useAdminNavigate'

import { AdminBreadcrumbs } from './AdminBreadcrumbs'
import { EntityIcon, WorkspaceIcon } from './EntityList/DirectoryParts'
import { EditorFieldRow, EditorFieldStack } from './EditorFieldRow'
import { editorFieldGap } from './adminFormLayout'
import { LanguageIndicator } from './LanguageIndicator'
import { PersistenceControls } from './PersistenceControls'
import { useInitialAdminRead } from './AdminPage'
import { useExplicitFieldErrors, type FieldIssue } from './SectionSave'
import { useAdminDirty } from './useAdminDirty'
import { ReadError } from './ReadError'
import {
  TranslationSurface,
  TranslationWorkspaceHeading,
  translationWorkspaceSx,
} from './TranslationWorkspaceParts'
import { useTranslationPoll } from './useTranslationPoll'
import { modelWarnings, selectableModel, useTranslationModels } from './useTranslationModels'
import { api, ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminTargetLocales, type AdminTargetLocale } from '@/admin/locales'
import {
  translationChanged,
  translationMessages as m,
  type TranslationSchema,
} from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import { saveFormShortcut } from '@/admin/shortcuts'

const workspace = 'translation-configurations'
const directoryPath = adminHref(workspace)
const assignmentsPath = adminHref(workspace, 'assignments')
const endpoint = 'translations/configurations'
const policiesPath = 'translations/policies'
const reasoningLabels: Partial<Record<string, string>> = m.reasoning
const assignmentLabels: Partial<Record<string, string>> = m.assignmentFields
const settingsByLocale = { cs: 'czech', sv: 'swedish' } as const satisfies Record<
  AdminTargetLocale,
  keyof Config
>
type LanguageSettingsKey = (typeof settingsByLocale)[AdminTargetLocale]
const ownerIcons = {
  hike: 'hike',
  location: 'hikingArea',
  tag: 'tag',
  photo: 'photo',
  achievement: 'achievement',
} as const
const assignmentColumns = { xs: '1fr', sm: 'minmax(0, 5fr) minmax(0, 2.25fr) minmax(0, 2.25fr)' }
type Config = FromSchema<TranslationSchema['TranslationConfigurationRead']>
type GlossaryTerm = FromSchema<TranslationSchema['GlossaryTerm']>
type LanguageSettings = {
  instructions: string
  glossary: (Omit<GlossaryTerm, 'do_not_translate'> & { do_not_translate?: boolean })[]
}
type ConfigWrite = Pick<Config, 'name' | 'model' | 'reasoning_effort' | 'instructions'> &
  Record<LanguageSettingsKey, LanguageSettings>
type Policy = FromSchema<TranslationSchema['FieldPolicyRead']>
type Assignment = Pick<Policy, 'configuration_id' | 'missing'>
type AssignmentDraft = { value: Assignment; expected: Assignment }
type Dirty = { onDirtyChange?: (dirty: boolean) => void }

function emptyConfig(): ConfigWrite {
  return {
    name: '',
    model: '',
    reasoning_effort: 'medium',
    instructions: '',
    swedish: { instructions: '', glossary: [] },
    czech: { instructions: '', glossary: [] },
  }
}

function writable({
  name,
  model,
  reasoning_effort,
  instructions,
  swedish,
  czech,
}: Config): ConfigWrite {
  return { name, model, reasoning_effort, instructions, swedish, czech }
}

function usage(count: number) {
  if (count === 0) {
    return m.noUsage
  }
  return count === 1 ? m.oneAssignedField : m.assignedCount.replace('{count}', String(count))
}

export function TranslationConfigurations({
  recordId,
  assignments,
  onDirtyChange,
}: Dirty & { recordId?: string; assignments?: boolean }) {
  const [assignmentDirty, setAssignmentDirty] = useState(false)
  const reportAssignmentDirty = useCallback(
    (dirty: boolean) => {
      setAssignmentDirty(dirty)
      onDirtyChange?.(dirty)
    },
    [onDirtyChange],
  )
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [configurations, policies] = await Promise.all([
        api(endpoint, 'GET', undefined, signal),
        assignments ? api(policiesPath, 'GET', undefined, signal) : [],
      ])
      return {
        configurations: configurations as unknown as Config[],
        policies: policies as unknown as Policy[],
      }
    },
    [assignments],
  )
  const read = useTranslationPoll(load)
  useInitialAdminRead({
    pending: !read.data && !read.error,
    error: read.error,
    retry: read.refresh,
  })
  const configurations = read.data?.configurations
  const selected = configurations?.find(({ id }) => id === recordId)
  if (recordId) {
    const showEditor = Boolean(selected || recordId === 'new')
    return (
      <Stack gap={2} sx={translationWorkspaceSx}>
        {!showEditor && <AdminBreadcrumbs />}
        {showEditor && (
          <ConfigEditor record={selected} onDirtyChange={onDirtyChange} refresh={read.refresh} />
        )}
        {read.error && <ReadError message={read.error} retry={read.refresh} />}
        {!showEditor && configurations && <Alert severity="info">{messages.loadFailed}</Alert>}
      </Stack>
    )
  }
  return (
    <Stack gap={3} sx={translationWorkspaceSx}>
      <TranslationWorkspaceHeading
        resource={workspace}
        title={m.configurations}
        description={m.configurationsDescription}
        showActions={!assignments}
        dirty={assignments && assignmentDirty}
        actions={
          <Button href={adminHref(workspace, 'new')} variant="contained">
            {m.addConfiguration}
          </Button>
        }
      />
      <Tabs
        value={assignments ? 'assignments' : 'directory'}
        aria-label={m.configurations}
        sx={{ borderBottom: 1, borderColor: 'divider' }}
      >
        <Tab value="directory" href={directoryPath} label={m.configurationDirectory} />
        <Tab value="assignments" href={assignmentsPath} label={m.fieldAssignments} />
      </Tabs>
      {read.error && <ReadError message={read.error} retry={read.refresh} />}
      {read.data &&
        (assignments ? (
          <FieldAssignments
            configurations={read.data.configurations}
            policies={read.data.policies}
            onDirtyChange={reportAssignmentDirty}
            refresh={read.refresh}
          />
        ) : (
          <ConfigDirectory configurations={read.data.configurations} />
        ))}
    </Stack>
  )
}

function ConfigDirectory({ configurations }: { configurations: Config[] }) {
  if (configurations.length === 0) {
    return <Typography color="text.secondary">{m.noConfigurations}</Typography>
  }
  return (
    <TranslationSurface>
      {configurations.map((config) => (
        <ListItemButton
          component="a"
          href={adminHref(workspace, config.id)}
          key={config.id}
          sx={{
            minHeight: 65,
            px: 2,
            py: 1.5,
            gap: 1.5,
            '& + &': { borderTop: 1, borderColor: 'divider' },
          }}
        >
          <Box sx={{ color: 'primary.main', display: 'flex' }}>
            <WorkspaceIcon resource={workspace} />
          </Box>
          <Stack gap={0.25} minWidth={0} sx={{ flex: 1 }}>
            <Typography variant="listingName" color="primary.main">
              {config.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {usage(config.field_types?.length ?? 0)}
            </Typography>
          </Stack>
          <IconChevronRight size={18} aria-hidden />
        </ListItemButton>
      ))}
    </TranslationSurface>
  )
}

function ConfigEditor({
  record,
  refresh,
  onDirtyChange,
}: Dirty & { record?: Config; refresh: () => void }) {
  const navigate = useAdminNavigate()
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors(undefined, form)
  const [baseline, setBaseline] = useState(() => (record ? writable(record) : emptyConfig()))
  const [draft, setDraft] = useState(baseline)
  const [lastRecord, setLastRecord] = useState(record)
  const [tab, setTab] = useState<'shared' | LanguageSettingsKey>('shared')
  const [copy, setCopy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const running = useRef(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline)
  const editing = Boolean(record && !copy)
  const active = editing && Boolean(record?.active)
  const assigned = editing ? (record?.field_types?.length ?? 0) : 0
  const models = useTranslationModels()
  useInitialAdminRead({
    pending: !models.data && !models.error,
    error: models.data ? false : models.error,
    retry: models.refresh,
  })
  const availableModels = models.data?.models.filter(selectableModel) ?? []
  const selectedModel = models.data?.models.find(({ id }) => id === draft.model)
  const listedModel = selectedModel && selectableModel(selectedModel)
  const efforts = selectedModel?.reasoning_efforts ?? []
  const validEffort = efforts.includes(draft.reasoning_effort)
  const validModel = Boolean(listedModel && validEffort && !models.error)
  const warnings = modelWarnings(selectedModel)
  if (record !== lastRecord) {
    setLastRecord(record)
    if (record && !dirty && !copy && !busy) {
      const saved = writable(record)
      setBaseline(saved)
      setDraft(saved)
    }
  }
  useAdminDirty(onDirtyChange, dirty || busy)

  function set<K extends keyof ConfigWrite>(
    field: K,
    value: ConfigWrite[K],
    changedPath: string = field,
  ) {
    validation.clear(changedPath)
    setDraft((current) => ({ ...current, [field]: value }))
  }

  function showIssues(issues: FieldIssue[]) {
    const section = issues[0]?.path[0]
    if (section) {
      setTab(section === 'swedish' || section === 'czech' ? section : 'shared')
    }
    validation.assign(issues, true)
  }

  async function perform(action: () => Promise<void>) {
    if (running.current || active) {
      return
    }
    running.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      window.dispatchEvent(new Event(translationChanged))
    } catch (error_) {
      if (error_ instanceof ApiError && error_.status === 422) {
        const issues = error_.issues.filter(({ path }) => Object.hasOwn(draft, path[0] ?? ''))
        if (issues.length > 0) {
          showIssues(issues)
          return
        }
      }
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
      refresh()
    } finally {
      setBusy(false)
      running.current = false
    }
  }

  function save() {
    if (active || busy) {
      return
    }
    const issues: FieldIssue[] = []
    if (!draft.name.trim()) {
      issues.push({ path: ['name'], message: m.enterConfigurationName })
    }
    if (!listedModel || models.error) {
      issues.push({ path: ['model'], message: m.selectModel })
    } else if (!validEffort) {
      issues.push({ path: ['reasoning_effort'], message: m.unsupportedReasoningEffort })
    }
    for (const locale of adminTargetLocales) {
      const language = settingsByLocale[locale]
      for (const [index, term] of draft[language].glossary.entries()) {
        if (!term.source_term.trim()) {
          issues.push({
            path: [language, 'glossary', String(index), 'source_term'],
            message: m.enterSourceTerm,
          })
        }
      }
    }
    setError('')
    showIssues(issues)
    if (issues.length > 0 || !validModel || (!dirty && editing)) {
      return
    }
    void perform(async () => {
      const saved = (await api(
        editing && record ? `${endpoint}/${record.id}` : endpoint,
        editing ? 'PUT' : 'POST',
        draft,
      )) as unknown as Config
      const values = writable(saved)
      setBaseline(values)
      setDraft(
        (current) =>
          Object.fromEntries(
            Object.entries(current).map(([field, value]) => [
              field,
              Object.is(value, draft[field as keyof ConfigWrite])
                ? values[field as keyof ConfigWrite]
                : value,
            ]),
          ) as ConfigWrite,
      )
      if (!editing) {
        navigate(adminHref(workspace, saved.id), { replace: true, persisted: true })
      } else {
        refresh()
      }
    })
  }

  async function duplicate() {
    if (
      !record ||
      busy ||
      (dirty && !(await confirmAdmin('discard', messages.discardUnsavedChanges)))
    ) {
      return
    }
    setCopy(true)
    setError('')
    setDraft({ ...writable(record), name: '' })
    setBaseline(writable(record))
    setTab('shared')
  }

  async function remove() {
    if (!record || assigned || !(await confirmAdmin('delete', m.confirmDelete, record.name))) {
      return
    }
    await perform(async () => {
      await api(`${endpoint}/${record.id}`, 'DELETE')
      navigate(directoryPath, { replace: true, persisted: true })
    })
  }

  return (
    <Stack
      component="form"
      noValidate
      ref={form}
      onKeyDown={saveFormShortcut}
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <Stack gap={2}>
        <TranslationWorkspaceHeading
          resource={workspace}
          title={editing && record ? record.name : m.addConfiguration}
          breadcrumbName={record?.name}
          dirty={dirty}
          description={editing && !assigned ? usage(assigned) : undefined}
          supportingAction={
            editing &&
            assigned > 0 && (
              <Link
                href={assignmentsPath}
                underline="hover"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.75,
                  minHeight: { xs: 'var(--admin-touch-target)', md: 0 },
                }}
              >
                {usage(assigned)}
                <IconChevronRight size={15} aria-hidden />
              </Link>
            )
          }
          actions={
            editing && (
              <Stack gap={0.5} alignItems={{ sm: 'end' }}>
                <Stack direction="row" flexWrap="wrap" gap={1}>
                  <Button variant="outlined" disabled={busy} onClick={() => void duplicate()}>
                    {m.duplicate}
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    disabled={busy || active || assigned > 0}
                    onClick={() => void remove()}
                  >
                    {m.deleteConfiguration}
                  </Button>
                </Stack>
                {assigned > 0 && (
                  <Typography variant="caption" color="text.secondary">
                    {m.reassignToDelete}
                  </Typography>
                )}
              </Stack>
            )
          }
        />
        <Tabs
          value={tab}
          onChange={(_, value: typeof tab) => {
            setTab(value)
          }}
          aria-label={m.configuration}
          sx={{ borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab value="shared" label={m.sharedSettings} />
          {adminTargetLocales.map((locale) => (
            <Tab
              key={locale}
              value={settingsByLocale[locale]}
              icon={<LanguageIndicator locale={locale} />}
              iconPosition="start"
              label={messages.galleryLanguages[locale]}
            />
          ))}
        </Tabs>
        {tab === 'shared' ? (
          <EditorFieldStack>
            <EditorFieldRow>
              <TextField
                label={m.configurationName}
                {...validation.field('name')}
                value={draft.name}
                required
                disabled={active || busy}
                onChange={(event) => {
                  set('name', event.target.value)
                }}
              />
            </EditorFieldRow>
            <EditorFieldRow>
              <TextField
                select
                label={m.model}
                {...validation.field('model')}
                value={draft.model}
                required
                disabled={active || busy || availableModels.length === 0 || Boolean(models.error)}
                onChange={(event) => {
                  validation.clear('reasoning_effort')
                  set('model', event.target.value)
                }}
              >
                {!listedModel && (
                  <MenuItem value={draft.model} disabled>
                    {draft.model || m.selectModel}
                  </MenuItem>
                )}
                {availableModels.map(({ id }) => (
                  <MenuItem key={id} value={id}>
                    {id}
                  </MenuItem>
                ))}
              </TextField>
            </EditorFieldRow>
            {warnings.length > 0 && (
              <Alert severity="warning">
                {warnings.join(' ')} {selectedModel?.shutdown_date && m.replaceDeprecatedModel}
              </Alert>
            )}
            {models.error && <ReadError message={models.error} retry={models.refresh} />}
            {models.data && !models.error && availableModels.length === 0 && (
              <ReadError message={m.noSupportedModels} retry={models.refresh} />
            )}
            <EditorFieldRow>
              <TextField
                select
                label={m.reasoningEffort}
                {...validation.field('reasoning_effort')}
                value={draft.reasoning_effort}
                disabled={active || busy || efforts.length === 0}
                onChange={(event) => {
                  set('reasoning_effort', event.target.value)
                }}
              >
                {!validEffort && (
                  <MenuItem value={draft.reasoning_effort} disabled>
                    {reasoningLabels[draft.reasoning_effort] ?? draft.reasoning_effort}
                  </MenuItem>
                )}
                {efforts.map((effort) => (
                  <MenuItem key={effort} value={effort}>
                    {reasoningLabels[effort] ?? effort}
                  </MenuItem>
                ))}
              </TextField>
            </EditorFieldRow>
            {efforts.length > 0 && !validEffort && !validation.issues.reasoning_effort && (
              <Alert severity="warning">{m.unsupportedReasoningEffort}</Alert>
            )}
            <TextField
              label={m.instructions}
              {...validation.field('instructions')}
              value={draft.instructions}
              disabled={active || busy}
              onChange={(event) => {
                set('instructions', event.target.value)
              }}
              multiline
              minRows={3}
            />
          </EditorFieldStack>
        ) : (
          <LanguageConfigForm
            key={tab}
            value={draft[tab]}
            language={tab}
            validation={validation}
            disabled={active || busy}
            onChange={(value, path) => {
              set(tab, value, path)
            }}
          />
        )}
      </Stack>
      <PersistenceControls
        submit
        showMode={false}
        automatic={false}
        action={m.saveConfiguration}
        signature={dirty ? JSON.stringify(draft) : ''}
        pending={busy}
        persisted={editing}
        blocked={active}
        invalid={validation.invalid}
        reason={active ? m.activeSettings : undefined}
        failure={error}
        onSave={save}
      />
    </Stack>
  )
}

function LanguageConfigForm({
  value,
  language,
  validation,
  disabled,
  onChange,
}: {
  value: LanguageSettings
  language: LanguageSettingsKey
  validation: ReturnType<typeof useExplicitFieldErrors>
  disabled: boolean
  onChange: (value: LanguageSettings, path: string) => void
}) {
  const [keys, setKeys] = useState(() => value.glossary.map(() => crypto.randomUUID()))
  const glossaryPath = language + '.glossary'
  function termPath(index: number, field: string) {
    return glossaryPath + '.' + String(index) + '.' + field
  }
  function update(index: number, patch: Partial<LanguageSettings['glossary'][number]>) {
    onChange(
      {
        ...value,
        glossary: value.glossary.map((term, line) =>
          line === index ? { ...term, ...patch } : term,
        ),
      },
      termPath(index, Object.keys(patch)[0]),
    )
  }
  const columns = {
    xs: 'minmax(0, 1fr) auto',
    md: 'minmax(0, 0.9fr) minmax(0, 1.5fr) minmax(0, 1.8fr) 40px',
  }
  return (
    <Stack gap={2}>
      <TextField
        label={m.languageInstructions}
        {...validation.field(language + '.instructions')}
        value={value.instructions}
        disabled={disabled}
        onChange={(event) => {
          onChange({ ...value, instructions: event.target.value }, language + '.instructions')
        }}
        multiline
        minRows={3}
      />
      <Stack gap={0.5}>
        <Stack direction="row" gap={1} justifyContent="space-between" alignItems="center">
          <Typography component="h2" variant="h6">
            {m.glossary}
          </Typography>
          <Button
            type="button"
            variant="outlined"
            startIcon={<IconPlus size={16} />}
            disabled={disabled}
            onClick={() => {
              setKeys((previous) => [...previous, crypto.randomUUID()])
              onChange(
                {
                  ...value,
                  glossary: [
                    ...value.glossary,
                    { source_term: '', target_term: null, context: null, do_not_translate: false },
                  ],
                },
                glossaryPath,
              )
            }}
          >
            {m.addTerm}
          </Button>
        </Stack>
        {value.glossary.length > 0 && (
          <TranslationSurface>
            <Box
              sx={{
                display: { xs: 'none', md: 'grid' },
                gridTemplateColumns: columns,
                gap: 1,
                px: 2,
                py: 0.75,
                bgcolor: 'divider',
              }}
            >
              {[m.sourceTerm, m.targetLanguageTerm, m.glossaryContext].map((title) => (
                <Typography key={title} variant="body2" fontWeight={500}>
                  {title}
                </Typography>
              ))}
            </Box>
            {value.glossary.map((term, index) => (
              <Box
                key={keys[index] ?? `term-${String(index)}`}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: columns,
                  columnGap: 1,
                  rowGap: editorFieldGap,
                  alignItems: 'start',
                  px: 2,
                  py: 0.5,
                }}
              >
                <TextField
                  value={term.source_term}
                  {...validation.field(termPath(index, 'source_term'))}
                  placeholder={m.sourceTerm}
                  disabled={disabled}
                  required
                  slotProps={{ htmlInput: { 'aria-label': m.sourceTerm } }}
                  onChange={(event) => {
                    update(index, { source_term: event.target.value })
                  }}
                />
                <Stack
                  direction={{ xs: 'column', lg: 'row' }}
                  gap={0.5}
                  alignItems={{ lg: 'center' }}
                  sx={{ gridColumn: { xs: '1', md: 'auto' }, minWidth: 0, order: { xs: 2, md: 0 } }}
                >
                  <TextField
                    fullWidth
                    value={term.target_term ?? ''}
                    {...validation.field(termPath(index, 'target_term'))}
                    placeholder={m.targetTerm}
                    disabled={disabled || term.do_not_translate}
                    slotProps={{ htmlInput: { 'aria-label': m.targetTerm } }}
                    onChange={(event) => {
                      update(index, { target_term: event.target.value || null })
                    }}
                  />
                  <FormControlLabel
                    sx={{ m: 0, whiteSpace: 'nowrap' }}
                    label={<Typography variant="caption">{m.doNotTranslate}</Typography>}
                    control={
                      <Checkbox
                        size="small"
                        checked={Boolean(term.do_not_translate)}
                        disabled={disabled}
                        onChange={(event) => {
                          update(index, { do_not_translate: event.target.checked })
                        }}
                      />
                    }
                  />
                </Stack>
                <TextField
                  value={term.context ?? ''}
                  {...validation.field(termPath(index, 'context'))}
                  placeholder={m.glossaryContext}
                  disabled={disabled}
                  slotProps={{ htmlInput: { 'aria-label': m.glossaryContext } }}
                  sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, order: { xs: 3, md: 0 } }}
                  onChange={(event) => {
                    update(index, { context: event.target.value || null })
                  }}
                />
                <Tooltip title={messages.remove}>
                  <span>
                    <IconButton
                      aria-label={messages.remove}
                      color="error"
                      disabled={disabled}
                      onClick={() => {
                        setKeys((previous) => previous.filter((_, line) => line !== index))
                        onChange(
                          {
                            ...value,
                            glossary: value.glossary.filter((_, line) => line !== index),
                          },
                          glossaryPath,
                        )
                      }}
                    >
                      <IconTrash size={16} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            ))}
          </TranslationSurface>
        )}
      </Stack>
    </Stack>
  )
}

function sameAssignment(a: Assignment, b: Assignment) {
  return a.configuration_id === b.configuration_id && a.missing === b.missing
}

function FieldAssignments({
  configurations,
  policies,
  refresh,
  onDirtyChange,
}: Dirty & { configurations: Config[]; policies: Policy[]; refresh: () => void }) {
  const [changes, setChanges] = useState<Partial<Record<string, AssignmentDraft>>>({})
  const [shown, setShown] = useState<Record<string, boolean>>({ hike: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const running = useRef(false)
  const dirty = Object.keys(changes).length > 0
  const conflicts = new Set(
    policies
      .filter((policy) => {
        const change = changes[policy.field_type]
        return change && !sameAssignment(change.expected, policy)
      })
      .map((policy) => policy.field_type),
  )
  useEffect(() => {
    onDirtyChange?.(dirty || busy)
    return () => onDirtyChange?.(false)
  }, [dirty, busy, onDirtyChange])

  function edit(policy: Policy, value: Assignment, acknowledge = false) {
    setChanges((previous) => {
      const next = { ...previous }
      const saved = { missing: policy.missing, configuration_id: policy.configuration_id }
      const expected = acknowledge ? saved : (previous[policy.field_type]?.expected ?? saved)
      if (sameAssignment(value, expected)) {
        delete next[policy.field_type]
      } else {
        next[policy.field_type] = { value, expected }
      }
      return next
    })
    setError('')
  }

  async function save() {
    if (running.current || !dirty || conflicts.size > 0) {
      return
    }
    running.current = true
    setBusy(true)
    setError('')
    try {
      await api(
        policiesPath,
        'PUT',
        Object.entries(changes).flatMap(([field_type, change]) =>
          change ? [{ field_type, ...change.value, expected: change.expected }] : [],
        ),
      )
      setChanges({})
      window.dispatchEvent(new Event(translationChanged))
    } catch (error_) {
      setError(
        error_ instanceof ApiError && error_.status === 412
          ? m.changedAssignments
          : error_ instanceof Error
            ? error_.message
            : messages.saveFailed,
      )
    } finally {
      refresh()
      setBusy(false)
      running.current = false
    }
  }

  return (
    <Stack
      component="form"
      noValidate
      onKeyDown={saveFormShortcut}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Stack gap={1}>
        {Object.entries(m.assignmentGroups).map(([kind, title]) => {
          const fields = policies.filter((policy) => policy.owner_type === kind)
          if (fields.length === 0) {
            return null
          }
          return (
            <Accordion
              key={kind}
              disableGutters
              expanded={Boolean(shown[kind])}
              onChange={(_, expanded) => {
                setShown((previous) => ({ ...previous, [kind]: expanded }))
              }}
              sx={{ '&::before': { display: 'none' } }}
            >
              <AccordionSummary expandIcon={<IconChevronDown size={18} />} sx={{ minHeight: 56 }}>
                <Stack direction="row" gap={1} alignItems="center">
                  <EntityIcon entity={ownerIcons[kind as keyof typeof ownerIcons]} />
                  <Typography fontWeight={500}>{title}</Typography>
                </Stack>
              </AccordionSummary>
              <AccordionDetails sx={{ p: 0, pb: 1 }}>
                <Box
                  sx={{
                    display: { xs: 'none', sm: 'grid' },
                    gridTemplateColumns: assignmentColumns,
                    gap: 2,
                    px: 2,
                    py: 0.75,
                    bgcolor: 'divider',
                  }}
                >
                  {[m.field, m.aiConfiguration, m.missingBehavior].map((label) => (
                    <Typography key={label} variant="body2" fontWeight={500}>
                      {label}
                    </Typography>
                  ))}
                </Box>
                {fields.map((policy) => {
                  const value = changes[policy.field_type]?.value ?? policy
                  const fieldName = assignmentLabels[policy.field_type] ?? policy.label
                  return (
                    <Box
                      key={policy.field_type}
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: assignmentColumns,
                        columnGap: { xs: 0.75, sm: 2 },
                        rowGap: editorFieldGap,
                        px: 2,
                        py: 0.5,
                        alignItems: 'center',
                      }}
                    >
                      <Stack minWidth={0}>
                        <Typography>{fieldName}</Typography>
                        {conflicts.has(policy.field_type) && (
                          <Stack gap={0.5} alignItems="start">
                            <Typography variant="caption" color="warning.main">
                              {m.savedAssignment
                                .replace(
                                  '{configuration}',
                                  configurations.find(({ id }) => id === policy.configuration_id)
                                    ?.name ?? m.manualOnly,
                                )
                                .replace('{missing}', m[policy.missing])}
                            </Typography>
                            <Stack direction="row" gap={0.5} flexWrap="wrap">
                              <Button
                                size="small"
                                onClick={() => {
                                  edit(policy, value, true)
                                }}
                              >
                                {m.keepInput}
                              </Button>
                              <Button
                                size="small"
                                onClick={() => {
                                  edit(policy, policy, true)
                                }}
                              >
                                {m.useSaved}
                              </Button>
                            </Stack>
                          </Stack>
                        )}
                      </Stack>
                      <TextField
                        select
                        size="small"
                        value={value.configuration_id ?? ''}
                        disabled={busy || policy.active}
                        slotProps={{
                          select: {
                            displayEmpty: true,
                            inputProps: { 'aria-label': `${policy.label} · ${m.aiConfiguration}` },
                          },
                        }}
                        onChange={(event) => {
                          edit(policy, {
                            missing: value.missing,
                            configuration_id: event.target.value || null,
                          })
                        }}
                      >
                        <MenuItem value="">{m.manualOnly}</MenuItem>
                        {configurations.map(({ id, name }) => (
                          <MenuItem key={id} value={id}>
                            {name}
                          </MenuItem>
                        ))}
                      </TextField>
                      {policy.allowed_missing.length === 1 ? (
                        <Typography variant="body2">{m[policy.allowed_missing[0]]}</Typography>
                      ) : (
                        <TextField
                          select
                          size="small"
                          value={value.missing}
                          disabled={busy}
                          slotProps={{
                            select: {
                              inputProps: {
                                'aria-label': `${policy.label} · ${m.missingBehavior}`,
                              },
                            },
                          }}
                          onChange={(event) => {
                            edit(policy, {
                              configuration_id: value.configuration_id,
                              missing: event.target.value as Assignment['missing'],
                            })
                          }}
                        >
                          {policy.allowed_missing.map((option) => (
                            <MenuItem key={option} value={option}>
                              {m[option]}
                            </MenuItem>
                          ))}
                        </TextField>
                      )}
                    </Box>
                  )
                })}
              </AccordionDetails>
            </Accordion>
          )
        })}
      </Stack>
      <PersistenceControls
        submit
        showMode={false}
        automatic={false}
        action={m.saveAssignments}
        signature={dirty ? JSON.stringify(changes) : ''}
        pending={busy}
        blocked={conflicts.size > 0}
        failure={error || (conflicts.size > 0 ? m.changedAssignments : '')}
        onSave={() => void save()}
      />
    </Stack>
  )
}
