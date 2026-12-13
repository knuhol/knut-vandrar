import { useCallback, useRef, useState } from 'react'

import { useAdminPolling } from '../ui/useAdminPolling'
import { api } from '@/admin/client'
import { FIELD_PATH, type FieldWorkspaceRead } from '@/admin/field'
import { REPLAY_REFRESH_MS } from '@/hiking/replay'
import messages from '@/admin/messages/en.json'

export type FieldSnapshot = Omit<FieldWorkspaceRead, 'polling'> & {
  polling: (NonNullable<FieldWorkspaceRead['polling']> & { readAt: number }) | null
}

export function useFieldWorkspace() {
  const [snapshot, setSnapshot] = useState<FieldSnapshot>()
  const [readError, setReadError] = useState('')
  const [pending, setPending] = useState<'test' | 'action' | 'review'>()
  const [retry, setRetry] = useState(0)
  const command = useRef(false)
  const latest = useRef(0)

  const read = useCallback(async (signal: AbortSignal) => {
    const request = ++latest.current
    try {
      const current = (await api(
        FIELD_PATH,
        'GET',
        undefined,
        AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      )) as FieldWorkspaceRead
      if (!signal.aborted && request === latest.current) {
        setSnapshot({
          ...current,
          polling: current.polling ? { ...current.polling, readAt: Date.now() } : null,
        })
        setReadError('')
      }
    } catch (error) {
      if (!signal.aborted && request === latest.current) {
        setReadError((error instanceof Error && error.message) || messages.field.error)
      }
    }
  }, [])

  const refresh = useCallback(
    async (signal: AbortSignal) => {
      if (!command.current) {
        await read(signal)
      }
    },
    [read],
  )
  const { signal: activeSignal } = useAdminPolling(
    refresh,
    retry,
    snapshot?.ongoing?.replay ? REPLAY_REFRESH_MS : undefined,
  )

  async function run(kind: NonNullable<typeof pending>, write: () => Promise<unknown>) {
    const signal = activeSignal.current
    if (command.current || !signal || signal.aborted) {
      return false
    }
    command.current = true
    latest.current += 1
    setPending(kind)
    try {
      await write()
      return true
    } finally {
      const currentSignal = activeSignal.current
      if (currentSignal && !currentSignal.aborted) {
        await read(currentSignal)
      }
      command.current = false
      setPending(undefined)
    }
  }

  return {
    snapshot,
    readError,
    pending,
    run,
    refresh: () => {
      setReadError('')
      setRetry((value) => value + 1)
    },
  }
}
