'use client'

import { useRef, useEffect, useState } from 'react'
import { Alert, Button, FormControlLabel, Stack, Switch, TextField } from '@mui/material'
import { PersistenceControls } from './PersistenceControls'
import { useEditableRecord } from './useEditableRecord'
import { NumberField } from './NumberField'
import { useExplicitFieldErrors } from './SectionSave'
import { FieldConflicts } from './FieldConflicts'
import { saveFormShortcut } from '@/admin/shortcuts'
import { api, ApiError } from '@/admin/client'
import { changes } from '@/admin/persistence'
import messages from '@/admin/messages/en.json'
import { record, text, valuesEqual, schemaFor, type Json } from '@/admin/resources'

function formValues(data: Json) {
  const settings = record(data)
  return {
    password: text(settings.password),
    active: settings.active === true,
    tracking_interval_minutes: settings.tracking_interval_minutes,
  }
}

export function MapShareSettings({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const form = useRef<HTMLFormElement>(null)
  const state = useEditableRecord(() => null)
  const value = record(state.value)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const validation = useExplicitFieldErrors(undefined, form)
  const constraints = schemaFor('MapShareSettings').properties ?? {}
  const [attempt, setAttempt] = useState(0)
  const dirty = !valuesEqual(state.baseline, state.value)
  useEffect(() => {
    onDirtyChange(dirty || busy)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, busy, onDirtyChange])
  const accept = state.accept
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      try {
        const result = await api('settings/mapshare', 'GET', undefined, controller.signal)
        if (!controller.signal.aborted) {
          accept(formValues(result))
        }
      } catch {
        if (!controller.signal.aborted) {
          setFeedback(messages.mapsharePasswordError)
        }
      }
    }
    void read()
    return () => {
      controller.abort()
    }
  }, [attempt, accept])
  function change(key: string, next: Json) {
    validation.clear()
    state.edit({ ...value, [key]: next })
    setFeedback('')
  }
  async function save() {
    if (!validation.validate(form.current, true)) {
      return
    }
    const sent = changes(state.baseline, state.value)
    if (sent.length === 0 || busy || state.conflicts.length > 0) {
      return
    }
    setBusy(true)
    setFeedback('')
    try {
      const result = await api('settings/mapshare', 'PATCH', {
        changes: sent.map((edit) => ({ ...edit })),
      })
      state.accept(formValues(result), sent)
      setFeedback('')
    } catch (error) {
      if (validation.report(error)) {
        setFeedback(messages.persistence.invalid)
        return
      }
      if (
        error instanceof Error &&
        'status' in error &&
        error instanceof ApiError &&
        error.status === 412
      ) {
        try {
          state.accept(formValues(await api('settings/mapshare')))
        } catch {
          setFeedback(messages.mapsharePasswordError)
        }
      }
      setFeedback(error instanceof Error ? error.message : messages.mapsharePasswordError)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Stack spacing={2} alignItems="flex-start">
      {state.value === null ? (
        <Button
          onClick={() => {
            setAttempt((previous) => previous + 1)
          }}
        >
          {feedback ? messages.retry : messages.loading}
        </Button>
      ) : (
        <Stack
          component="form"
          ref={form}
          spacing={2}
          onKeyDown={saveFormShortcut}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <FormControlLabel
            label={messages.mapshareActive}
            control={
              <Switch
                checked={value.active === true}
                onChange={(_, checked) => {
                  change('active', checked)
                }}
              />
            }
          />
          <TextField
            type="password"
            autoComplete="off"
            label={messages.mapsharePassword}
            {...validation.field('password')}
            helperText={validation.issues.password || messages.mapsharePasswordHelp}
            value={text(value.password)}
            slotProps={{ htmlInput: { maxLength: constraints.password.maxLength } }}
            onChange={(event) => {
              change('password', event.target.value)
            }}
          />
          <div data-field="tracking_interval_minutes">
            <NumberField
              required
              integer
              label={messages.mapshareTrackingInterval}
              error={validation.issues.tracking_interval_minutes}
              value={value.tracking_interval_minutes}
              min={(constraints.tracking_interval_minutes.exclusiveMinimum ?? 0) + 1}
              max={constraints.tracking_interval_minutes.maximum}
              onChange={(next) => {
                change('tracking_interval_minutes', next)
              }}
            />
          </div>
          <FieldConflicts state={state} resolve={state.resolve} />

          <PersistenceControls
            automatic={false}
            pending={busy}
            blocked={state.conflicts.length > 0}
            action={messages.saveMapshareSettings}
            signature={dirty ? JSON.stringify(value) : ''}
            failure={feedback === messages.persistence.invalid ? undefined : feedback}
            invalid={Object.keys(validation.issues).length > 0}
            onSave={save}
            submit
          />
          <Stack direction="row" spacing={1}>
            <Button
              disabled={busy}
              onClick={() => {
                state.edit(state.baseline)
                validation.clear()
                setFeedback('')
              }}
            >
              {messages.cancel}
            </Button>
          </Stack>
        </Stack>
      )}
      {feedback && state.value === null && <Alert severity="error">{feedback}</Alert>}
    </Stack>
  )
}
