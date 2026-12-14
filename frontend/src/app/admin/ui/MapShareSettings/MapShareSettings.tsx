'use client'

import { useRef, useState, type ReactNode } from 'react'
import {
  Button,
  Box,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  IconCopy,
  IconEye,
  IconEyeOff,
  IconLink,
  IconAdjustmentsHorizontal,
} from '@tabler/icons-react'
import { PersistenceControls } from '../PersistenceControls/PersistenceControls'
import type { useEditableRecord } from '../useEditableRecord'
import { EditorFieldRow, EditorFieldStack } from '../EditorFieldRow/EditorFieldRow'
import { Panel, Panels } from '../EditorPanels/EditorPanels'
import { NumberField } from '../NumberField'
import { useExplicitFieldErrors } from '../SectionSave'
import { FieldConflicts } from '../FieldConflicts'
import styles from './MapShareSettings.module.scss'
import { saveFormShortcut } from '@/admin/shortcuts'
import { api } from '@/admin/client'
import { fieldChange, changes } from '@/admin/persistence'
import messages from '@/admin/messages/en.json'
import { MAPSHARE_PATH } from '@/admin/mapshare'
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
  connectionTest?: ReactNode
  children?: ReactNode
}) {
  const connection = scope === 'connection'
  const form = useRef<HTMLFormElement>(null)
  const value = record(state.value)
  const [feedback, setFeedback] = useState('')
  const [copyFeedback, setCopyFeedback] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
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
      const submission = state.begin(sent)
      if (!submission) {
        return
      }
      try {
        const result = await api(MAPSHARE_PATH, 'PATCH', { changes: sent })
        submission.acknowledge(result)
        if (connection) {
          onConnectionSaved?.()
        }
      } catch (error) {
        if (!validation.report(error, true)) {
          setFeedback(error instanceof Error ? error.message : labels.saveFailed)
        }
      } finally {
        submission.finish()
      }
    })
  }
  const settingsPanel = (
    <Panel
      title={connection ? labels.setup : labels.deviceSettings}
      icon={connection ? IconLink : IconAdjustmentsHorizontal}
      entity="garmin"
      dirty={dirty}
      formWidth={connection ? 'medium' : 'compact'}
    >
      {children}
      {connection ? (
        <EditorFieldStack>
          <EditorFieldRow>
            <TextField
              type={passwordVisible ? 'text' : 'password'}
              autoComplete="new-password"
              className={styles.password}
              label={messages.mapsharePassword}
              {...validation.field('password')}
              {...fieldChange(value.password, record(state.baseline).password)}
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
                        type="button"
                        size="small"
                        aria-label={passwordVisible ? labels.hidePassword : labels.showPassword}
                        onMouseDown={(event) => {
                          event.preventDefault()
                        }}
                        onClick={() => {
                          setPasswordVisible(!passwordVisible)
                        }}
                      >
                        {passwordVisible ? (
                          <IconEyeOff size={20} aria-hidden />
                        ) : (
                          <IconEye size={20} aria-hidden />
                        )}
                      </IconButton>
                      <IconButton
                        type="button"
                        size="small"
                        aria-label={labels.copyPassword}
                        disabled={!value.password}
                        onClick={() => void copyPassword()}
                        edge="end"
                      >
                        <IconCopy size={18} aria-hidden />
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
        </EditorFieldStack>
      ) : (
        <Box data-field="tracking_interval_minutes">
          <EditorFieldRow>
            <NumberField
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
          {connectionTest}
        </Panels>
      ) : (
        settingsPanel
      )}
      <PersistenceControls
        showMode={false}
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
          dirty && (
            <Button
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
            </Button>
          )
        }
      />
    </Stack>
  )
}
