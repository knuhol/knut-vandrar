'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, FormControlLabel, Stack, Switch, TextField } from '@mui/material'
import { saveFormShortcut } from '@/admin/shortcuts'

import { api } from '@/admin/client'
import { persistenceFeedbackSx } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { record, text } from '@/admin/resources'

const maxIntervalMinutes = 2_147_483_647

export function MapShareSettings({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [password, setPassword] = useState<string>()
  const [intervalInput, setIntervalInput] = useState('')
  const intervalMinutes = Number(intervalInput)
  const validInterval =
    Number.isInteger(intervalMinutes) &&
    intervalMinutes > 0 &&
    intervalMinutes <= maxIntervalMinutes
  const [active, setActive] = useState(false)
  const [busy, setBusy] = useState(true)
  const [feedback, setFeedback] = useState<'error' | 'success'>()

  const [baseline, setBaseline] = useState({ password: '', active: false, interval: '' })
  const dirty =
    password !== undefined &&
    (password !== baseline.password ||
      active !== baseline.active ||
      intervalInput !== baseline.interval)
  useEffect(() => {
    onDirtyChange(dirty)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange])

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    async function load() {
      try {
        const settings = record(await api('settings/mapshare'))
        if (!current) {
          return
        }
        const savedInterval = settings.tracking_interval_minutes
        const saved = {
          password: text(settings.password),
          active: settings.active === true,
          interval: typeof savedInterval === 'number' ? String(savedInterval) : '',
        }
        setBaseline(saved)
        setPassword(saved.password)
        setIntervalInput(saved.interval)
        setActive(saved.active)
      } catch {
        if (current) {
          setFeedback('error')
        }
      } finally {
        if (current) {
          setBusy(false)
        }
      }
    }
    void load()
    return () => {
      current = false
    }
  }, [attempt])

  async function save(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password === undefined || !validInterval || (active && !password.trim())) {
      return
    }
    setBusy(true)
    setFeedback(undefined)
    try {
      await api('settings/mapshare', 'PUT', {
        password,
        active,
        tracking_interval_minutes: intervalMinutes,
      })
      setBaseline({ password, active, interval: intervalInput })
      setFeedback('success')
    } catch {
      setFeedback('error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack spacing={2} alignItems="flex-start">
      {password === undefined ? (
        <Button
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setFeedback(undefined)
            setAttempt(attempt + 1)
          }}
        >
          {busy ? messages.loading : messages.retry}
        </Button>
      ) : (
        <Stack
          component="form"
          onKeyDown={saveFormShortcut}
          spacing={2}
          onSubmit={(event: React.SyntheticEvent<HTMLFormElement>) => {
            void save(event)
          }}
        >
          <FormControlLabel
            label={messages.mapshareActive}
            control={
              <Switch
                checked={active}
                disabled={busy}
                onChange={(_, checked) => {
                  setActive(checked)
                }}
              />
            }
          />
          <TextField
            disabled={busy}
            type="password"
            autoComplete="off"
            label={messages.mapsharePassword}
            helperText={messages.mapsharePasswordHelp}
            value={password}
            slotProps={{ htmlInput: { maxLength: 256 } }}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
          <TextField
            required
            disabled={busy}
            type="number"
            label={messages.mapshareTrackingInterval}
            value={intervalInput}
            slotProps={{ htmlInput: { min: 1, max: maxIntervalMinutes, step: 1 } }}
            onChange={(event) => {
              setIntervalInput(event.target.value)
            }}
          />
          <Stack direction="row" spacing={1}>
            <Button
              type="submit"
              variant="contained"
              disabled={busy || !validInterval || (active && !password.trim())}
            >
              {messages.saveMapshareSettings}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setPassword(baseline.password)
                setIntervalInput(baseline.interval)
                setActive(baseline.active)
                setFeedback(undefined)
              }}
            >
              {messages.cancel}
            </Button>
          </Stack>
        </Stack>
      )}
      {feedback && (
        <Alert
          severity={feedback}
          sx={
            password === undefined
              ? undefined
              : persistenceFeedbackSx(feedback === 'success' ? 'saved' : 'failed')
          }
        >
          {feedback === 'success' ? messages.mapsharePasswordSaved : messages.mapsharePasswordError}
        </Alert>
      )}
    </Stack>
  )
}
