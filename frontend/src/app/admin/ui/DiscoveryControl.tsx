'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, Stack } from '@mui/material'
import { OperationStatus } from './PersistenceControls'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { record } from '@/admin/resources'

const path = 'settings/mapshare/discovery'

export function DiscoveryControl({ onPending }: { onPending?: (pending: boolean) => void }) {
  const [state, setState] = useState<ReturnType<typeof record>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    onPending?.(busy)
    return () => onPending?.(false)
  }, [busy, onPending])
  const armed = Boolean(state.armed_at)
  useEffect(() => {
    if (busy) {
      return
    }
    let mounted = true
    let timer: ReturnType<typeof globalThis.setTimeout> | undefined
    const load = async () => {
      try {
        const result = record(await api(path))
        if (mounted) {
          setState(result)
          setError('')
        }
      } catch {
        if (mounted) {
          setError(messages.saveFailed)
        }
      } finally {
        if (mounted && armed) {
          timer = globalThis.setTimeout(() => void load(), 15_000)
        }
      }
    }
    void load()
    return () => {
      mounted = false
      globalThis.clearTimeout(timer)
    }
  }, [armed, busy])
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      setState(record(await api(path, 'PUT', { armed: !state.armed_at })))
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Stack alignItems="flex-start">
      {busy && <OperationStatus label={messages.persistence.processing} />}
      {!busy && !state.can_arm && !state.armed_at && (
        <Alert severity="info">{messages.discoveryUnavailable}</Alert>
      )}
      {Boolean(state.armed_at) && <Alert severity="info">{messages.discoveryArmed}</Alert>}
      <Button
        variant="contained"
        disabled={busy || (!state.can_arm && !state.armed_at)}
        onClick={() => void toggle()}
      >
        {state.armed_at ? messages.disarmDiscovery : messages.armDiscovery}
      </Button>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  )
}
