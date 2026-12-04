'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import type { FromSchema } from 'fets'
import { EditorFieldGrid, EditorFieldRow } from './EditorFieldRow'
import { Panel, Panels } from './EditorPanels'
import { LanguageIndicator } from './LanguageIndicator'
import { ReadError } from './ReadError'
import { useTranslationPoll } from './useTranslationPoll'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { saveFormShortcut } from '@/admin/shortcuts'
import {
  translationChanged,
  translationFieldPath,
  translationMessages as m,
  type TranslationSchema,
} from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'

const languages = { swedish: 'sv', czech: 'cs' } as const
const reasoning = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

type Config = FromSchema<TranslationSchema['TranslationConfigurationRead']>
type ConfigWrite = FromSchema<TranslationSchema['TranslationConfigurationWrite']>
type LanguageSettings = ConfigWrite['swedish']
type Policy = FromSchema<TranslationSchema['FieldPolicyRead']>
type Assignment = Pick<Policy, 'configuration_id' | 'missing'>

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

function editable(config: Config): ConfigWrite {
  const { name, model, reasoning_effort, instructions, swedish, czech } = config
  return { name, model, reasoning_effort, instructions, swedish, czech }
}

export function TranslationConfigurations({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void
}) {
  const load = useCallback(async (signal: AbortSignal) => {
    const [configurations, policies] = await Promise.all([
      api('translations/configurations', 'GET', undefined, signal),
      api('translations/policies', 'GET', undefined, signal),
    ])
    return {
      configurations: configurations as unknown as Config[],
      policies: policies as unknown as Policy[],
    }
  }, [])
  const read = useTranslationPoll(load)
  const [picked, setPicked] = useState('')
  const [draft, setDraft] = useState<ConfigWrite>()
  const [baseline, setBaseline] = useState<ConfigWrite>()
  const [copyOf, setCopyOf] = useState<string>()
  const [changes, setChanges] = useState<Record<string, Assignment>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const modified = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(baseline))
  const assigned = read.data?.configurations.find((config) => config.id === picked)
  const assignedFields = assigned?.field_types ?? []
  const dirty = modified || Object.keys(changes).length > 0

  useEffect(() => {
    onDirtyChange?.(dirty || busy)
    return () => onDirtyChange?.(false)
  }, [dirty, busy, onDirtyChange])

  function open(config: Config) {
    const value = editable(config)
    setPicked(config.id)
    setDraft(value)
    setBaseline(value)
    setCopyOf(undefined)
  }

  async function select(value: string) {
    if (busy || (modified && !(await confirmAdmin('discard', messages.discardUnsavedChanges)))) {
      return
    }
    setError('')
    const config = read.data?.configurations.find((candidate) => candidate.id === value)
    if (config) {
      open(config)
    } else {
      setPicked('')
      setCopyOf(undefined)
      setBaseline(emptyConfig())
      setDraft(emptyConfig())
    }
  }

  async function perform(work: () => Promise<void>) {
    if (busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await work()
      read.refresh()
      window.dispatchEvent(new Event(translationChanged))
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  function save() {
    if (!draft || assigned?.active) {
      return
    }
    const values = draft
    void perform(async () => {
      const config = (await (copyOf
        ? api(`translations/configurations/${copyOf}/duplicate`, 'POST', { name: values.name })
        : picked
          ? api(`translations/configurations/${picked}`, 'PUT', values)
          : api('translations/configurations', 'POST', values))) as unknown as Config
      open(config)
    })
  }

  async function duplicate() {
    if (
      !assigned ||
      (modified && !(await confirmAdmin('discard', messages.discardUnsavedChanges)))
    ) {
      return
    }
    const values = editable(assigned)
    setPicked('')
    setCopyOf(assigned.id)
    setBaseline(values)
    setDraft({ ...values, name: '' })
  }

  async function remove() {
    if (
      !assigned ||
      assigned.active ||
      !(await confirmAdmin('delete', m.confirmDelete, assigned.name))
    ) {
      return
    }
    void perform(async () => {
      await api(`translations/configurations/${assigned.id}`, 'DELETE')
      setPicked('')
      setDraft(undefined)
      setBaseline(undefined)
      setCopyOf(undefined)
    })
  }

  function changePolicy(policy: Policy, value: Assignment) {
    setChanges((old) => {
      const next = { ...old }
      if (value.configuration_id === policy.configuration_id && value.missing === policy.missing) {
        delete next[policy.field_type]
      } else {
        next[policy.field_type] = value
      }
      return next
    })
  }

  function savePolicy(key: string) {
    void perform(async () => {
      await api(`translations/policies/${translationFieldPath(key)}`, 'PUT', changes[key])
      setChanges((old) => {
        const next = { ...old }
        delete next[key]
        return next
      })
    })
  }

  return (
    <Stack gap={2}>
      <Typography component="h1" variant="h5">
        {m.configurations}
      </Typography>
      {read.error && <ReadError message={read.error} retry={read.refresh} />}
      {error && <Alert severity="error">{error}</Alert>}
      <Panel title={m.configuration}>
        <Stack gap={2}>
          <EditorFieldRow>
            <TextField
              select
              label={m.configuration}
              value={picked}
              disabled={busy}
              onChange={(event) => void select(event.target.value)}
            >
              <MenuItem value="">{m.newConfiguration}</MenuItem>
              {read.data?.configurations.map((config) => (
                <MenuItem key={config.id} value={config.id}>
                  {config.name}
                </MenuItem>
              ))}
            </TextField>
          </EditorFieldRow>
          {!draft && (
            <Button
              variant="outlined"
              sx={{ alignSelf: 'flex-start' }}
              onClick={() => void select('')}
            >
              {m.newConfiguration}
            </Button>
          )}
          {draft && (
            <Stack
              component="form"
              gap={2}
              noValidate
              onKeyDown={saveFormShortcut}
              onSubmit={(event) => {
                event.preventDefault()
                save()
              }}
            >
              <EditorFieldGrid>
                <TextField
                  label={m.configurationName}
                  disabled={busy || assigned?.active}
                  required
                  value={draft.name}
                  onChange={(event) => {
                    setDraft({ ...draft, name: event.target.value })
                  }}
                />
                {!copyOf && (
                  <>
                    <TextField
                      label={m.model}
                      disabled={busy || assigned?.active}
                      required
                      value={draft.model}
                      onChange={(event) => {
                        setDraft({ ...draft, model: event.target.value })
                      }}
                    />
                    <TextField
                      select
                      label={m.reasoningEffort}
                      disabled={busy || assigned?.active}
                      required
                      value={draft.reasoning_effort}
                      onChange={(event) => {
                        setDraft({ ...draft, reasoning_effort: event.target.value })
                      }}
                    >
                      {[...new Set([...reasoning, draft.reasoning_effort])].map((effort) => (
                        <MenuItem key={effort} value={effort}>
                          {effort}
                        </MenuItem>
                      ))}
                    </TextField>
                  </>
                )}
              </EditorFieldGrid>
              {!copyOf && (
                <>
                  <TextField
                    label={m.instructions}
                    disabled={busy || assigned?.active}
                    value={draft.instructions}
                    multiline
                    minRows={2}
                    onChange={(event) => {
                      setDraft({ ...draft, instructions: event.target.value })
                    }}
                  />
                  <Panels>
                    {(['swedish', 'czech'] as const).map((language) => (
                      <LanguageConfigForm
                        key={language}
                        language={languages[language]}
                        value={draft[language]}
                        disabled={busy || Boolean(assigned?.active)}
                        onChange={(value) => {
                          setDraft({ ...draft, [language]: value })
                        }}
                      />
                    ))}
                  </Panels>
                </>
              )}
              {assigned && (
                <Typography color="text.secondary">
                  {m.usage} ·{' '}
                  {assignedFields.length > 0
                    ? assignedFields
                        .map(
                          (key) =>
                            read.data?.policies.find((policy) => policy.field_type === key)
                              ?.label ?? key,
                        )
                        .join(', ')
                    : m.noUsage}
                </Typography>
              )}
              <Stack direction="row" flexWrap="wrap" gap={1}>
                <Button
                  type="submit"
                  variant="contained"
                  disabled={
                    busy ||
                    assigned?.active ||
                    !draft.name.trim() ||
                    (!copyOf && !draft.model.trim())
                  }
                >
                  {copyOf ? m.duplicate : messages.save}
                </Button>
                {assigned && (
                  <>
                    <Button variant="outlined" disabled={busy} onClick={() => void duplicate()}>
                      {m.duplicate}
                    </Button>
                    <Button
                      variant="outlined"
                      color="error"
                      disabled={busy || assigned.active || assignedFields.length > 0}
                      onClick={() => void remove()}
                    >
                      {messages.remove}
                    </Button>
                  </>
                )}
              </Stack>
            </Stack>
          )}
        </Stack>
      </Panel>
      <Panel title={m.fieldAssignments}>
        <Stack gap={1}>
          {read.data?.policies.map((policy) => {
            const value = changes[policy.field_type] ?? policy
            return (
              <Box key={policy.field_type} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
                <Typography sx={{ mb: 0.75 }}>{policy.label}</Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={1}>
                  <TextField
                    select
                    label={m.configuration}
                    value={value.configuration_id ?? ''}
                    disabled={busy || policy.active}
                    onChange={(event) => {
                      changePolicy(policy, {
                        missing: value.missing,
                        configuration_id: event.target.value || null,
                      })
                    }}
                  >
                    <MenuItem value="">{m.manualOnly}</MenuItem>
                    {read.data?.configurations.map((config) => (
                      <MenuItem key={config.id} value={config.id}>
                        {config.name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    select
                    label={m.missingBehavior}
                    value={value.missing}
                    disabled={busy || policy.allowed_missing.length === 1}
                    onChange={(event) => {
                      changePolicy(policy, {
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
                  <Button
                    variant="outlined"
                    disabled={
                      busy ||
                      !changes[policy.field_type] ||
                      (policy.active && value.configuration_id !== policy.configuration_id)
                    }
                    onClick={() => {
                      savePolicy(policy.field_type)
                    }}
                  >
                    {messages.save}
                  </Button>
                </Stack>
              </Box>
            )
          })}
        </Stack>
      </Panel>
    </Stack>
  )
}

function LanguageConfigForm({
  language,
  value,
  disabled,
  onChange,
}: {
  language: 'sv' | 'cs'
  value: LanguageSettings
  disabled: boolean
  onChange: (value: LanguageSettings) => void
}) {
  return (
    <Panel
      title={messages.galleryLanguages[language]}
      headingBadge={<LanguageIndicator locale={language} />}
    >
      <Stack gap={1}>
        <TextField
          label={m.languageInstructions}
          value={value.instructions}
          multiline
          minRows={2}
          onChange={(event) => {
            onChange({ ...value, instructions: event.target.value })
          }}
        />
        <Typography variant="subtitle1">{m.glossary}</Typography>
        {value.glossary.map((term, index) => {
          function edit(next: typeof term) {
            onChange({
              ...value,
              glossary: value.glossary.map((item, position) => (position === index ? next : item)),
            })
          }
          return (
            <Stack key={index} gap={1} sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
              <EditorFieldGrid>
                <TextField
                  label={m.sourceTerm}
                  required
                  value={term.source_term}
                  onChange={(event) => {
                    edit({ ...term, source_term: event.target.value })
                  }}
                />
                <TextField
                  label={m.targetTerm}
                  value={term.target_term ?? ''}
                  onChange={(event) => {
                    edit({ ...term, target_term: event.target.value || null })
                  }}
                />
              </EditorFieldGrid>
              <TextField
                label={m.glossaryContext}
                value={term.context ?? ''}
                onChange={(event) => {
                  edit({ ...term, context: event.target.value || null })
                }}
              />
              <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
                <FormControlLabel
                  label={m.doNotTranslate}
                  control={
                    <Checkbox
                      checked={Boolean(term.do_not_translate)}
                      onChange={(event) => {
                        edit({ ...term, do_not_translate: event.target.checked })
                      }}
                    />
                  }
                />
                <Button
                  variant="outlined"
                  color="error"
                  disabled={disabled}
                  onClick={() => {
                    onChange({
                      ...value,
                      glossary: value.glossary.filter((_, position) => position !== index),
                    })
                  }}
                >
                  {messages.remove}
                </Button>
              </Stack>
            </Stack>
          )
        })}
        <Button
          variant="outlined"
          disabled={disabled}
          sx={{ alignSelf: 'flex-start' }}
          onClick={() => {
            onChange({
              ...value,
              glossary: [
                ...value.glossary,
                { source_term: '', target_term: null, context: null, do_not_translate: false },
              ],
            })
          }}
        >
          {m.addTerm}
        </Button>
      </Stack>
    </Panel>
  )
}
