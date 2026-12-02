'use client'

import { useRef, useState, type ReactNode } from 'react'
import {
  Box,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import { Copy, Link2, SlidersHorizontal } from 'lucide-react'
import { PersistenceControls } from './PersistenceControls'
import type { useEditableRecord } from './useEditableRecord'
import { EditorFieldRow } from './EditorFieldRow'
import { EditorActionButton } from './EditorActions'
import { Panel, Panels } from './EditorPanels'
import { NumberField } from './NumberField'
import { useExplicitFieldErrors } from './SectionSave'
import { FieldConflicts } from './FieldConflicts'
import { saveFormShortcut } from '@/admin/shortcuts'
import { api } from '@/admin/client'
import { changes } from '@/admin/persistence'
import messages from '@/admin/messages/en.json'
import { mapsharePath } from '@/admin/mapshare'
import { record, text, schemaFor, type Json } from '@/admin/resources'

const labels = messages.garmin
const constraints = schemaFor('MapShareSettings').properties ?? {}
export type MapShareSaveScope = 'connection' | 'tracking'

export function MapShareSettings({
  scope,
  state,
  saving,
  blocked,
  runSave,
  onConnectionSaved,
  connectionTest,
  children,
}: {
  scope: MapShareSaveScope
  state: ReturnType<typeof useEditableRecord>
  saving: boolean
  blocked: boolean
  runSave: (save: () => Promise<void>) => Promise<void>
  onConnectionSaved?: () => void
  connectionTest?: { panel: ReactNode; disabled: boolean; onTest: () => void }
  children?: ReactNode
}) {
  const connection = scope === 'connection'
  const form = useRef<HTMLFormElement>(null)
  const value = record(state.value)
  const [feedback, setFeedback] = useState('')
  const [copyFeedback, setCopyFeedback] = useState('')
  const validation = useExplicitFieldErrors(undefined, form)
  const belongs = (path: string[]) => (path[0] === 'password') === connection
  const sent = changes(state.baseline, state.value).filter((edit) => belongs(edit.path))
  const conflicts = state.conflicts.filter((path) => belongs(path))
  const dirty = sent.length > 0

  function change(key: string, next: Json) {
    validation.clear()
    state.edit({ ...value, [key]: next })
    setFeedback('')
    setCopyFeedback('')
  }
  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(text(value.password))
      setCopyFeedback(labels.copiedPassword)
    } catch {
      setCopyFeedback(labels.copyFailed)
    }
  }
  async function save() {
    if (
      !dirty ||
      blocked ||
      saving ||
      conflicts.length > 0 ||
      !validation.validate(form.current, true)
    ) {
      return
    }
    setFeedback('')
    await runSave(async () => {
      try {
        const result = await api(mapsharePath, 'PATCH', { changes: sent })
        state.accept(result, sent)
        if (connection) {
          onConnectionSaved?.()
        }
      } catch (error) {
        if (
          !validation.report(error, true, (path) =>
            !connection && path[0] === 'password' ? ['active'] : path,
          )
        ) {
          setFeedback(error instanceof Error ? error.message : labels.saveFailed)
        }
      }
    })
  }
  const settingsPanel = (
    <Panel
      title={connection ? labels.setup : labels.deviceSettings}
      icon={connection ? Link2 : SlidersHorizontal}
      entity="garmin"
    >
      {children}
      {connection ? (
        <Stack spacing={1}>
          <EditorFieldRow standalone>
            <TextField
              size="small"
              type="text"
              autoComplete="off"
              sx={{ '& .MuiInputBase-input': { fontFamily: 'monospace' } }}
              label={messages.mapsharePassword}
              {...validation.field('password')}
              value={text(value.password)}
              slotProps={{
                htmlInput: {
                  maxLength: constraints.password.maxLength,
                  spellCheck: false,
                  autoCapitalize: 'none',
                },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        aria-label={labels.copyPassword}
                        disabled={!value.password}
                        onClick={() => void copyPassword()}
                        edge="end"
                      >
                        <Copy size={18} aria-hidden />
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
              onChange={(event) => {
                change('password', event.target.value)
              }}
            />
          </EditorFieldRow>
          {copyFeedback && (
            <Typography role="status" variant="body2">
              {copyFeedback}
            </Typography>
          )}
        </Stack>
      ) : (
        <>
          <Box data-field="tracking_interval_minutes">
            <EditorFieldRow compact>
              <NumberField
                compact
                required
                integer
                label={messages.mapshareTrackingInterval}
                unit={labels.minuteUnit}
                help={labels.deviceIntervalHelp}
                error={validation.issues.tracking_interval_minutes}
                value={value.tracking_interval_minutes}
                min={(constraints.tracking_interval_minutes.exclusiveMinimum ?? 0) + 1}
                max={constraints.tracking_interval_minutes.maximum}
                onChange={(next) => {
                  change('tracking_interval_minutes', next)
                }}
              />
            </EditorFieldRow>
          </Box>
          <Box data-field="active">
            <FormControlLabel
              label={messages.mapshareActive}
              control={
                <Switch
                  checked={value.active === true}
                  slotProps={{
                    input: {
                      'aria-describedby': validation.issues.active
                        ? 'garmin-visibility-error'
                        : undefined,
                    },
                  }}
                  onChange={(_, checked) => {
                    change('active', checked)
                  }}
                />
              }
            />
            {validation.issues.active && (
              <Typography id="garmin-visibility-error" variant="body2" color="error.light">
                {validation.issues.active}
              </Typography>
            )}
          </Box>
        </>
      )}
      <FieldConflicts state={state} paths={conflicts} resolve={state.resolve} />
    </Panel>
  )

  return (
    <Stack
      component="form"
      ref={form}
      onKeyDown={saveFormShortcut}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      {connectionTest ? (
        <Panels>
          {settingsPanel}
          {connectionTest.panel}
        </Panels>
      ) : (
        settingsPanel
      )}
      <PersistenceControls
        showMode={false}
        divider={false}
        automatic={false}
        pending={saving}
        blocked={blocked || conflicts.length > 0}
        action={connection ? labels.saveConnection : messages.saveMapshareSettings}
        signature={dirty ? scope : ''}
        failure={dirty ? feedback : undefined}
        invalid={Object.keys(validation.issues).length > 0}
        onSave={save}
        submit
        secondaryActions={
          <>
            {connectionTest && (
              <EditorActionButton
                type="button"
                variant="outlined"
                disabled={connectionTest.disabled}
                onClick={connectionTest.onTest}
              >
                {labels.test}
              </EditorActionButton>
            )}
            {dirty && (
              <EditorActionButton
                type="button"
                variant="text"
                disabled={saving}
                onClick={() => {
                  for (const edit of sent) {
                    state.resolve(edit.path, true)
                  }
                  validation.clear()
                  setFeedback('')
                  setCopyFeedback('')
                }}
              >
                {messages.cancel}
              </EditorActionButton>
            )}
          </>
        }
      />
    </Stack>
  )
}
