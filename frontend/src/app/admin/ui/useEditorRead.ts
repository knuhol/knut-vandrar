import { useCallback, useState } from 'react'

import { useAdminPolling } from './useAdminPolling'
import messages from '@/admin/messages/en.json'

export function useEditorRead<T>(read?: (signal: AbortSignal) => Promise<T>, interval?: number) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{
    data?: T
    error?: string
    revision: number
    read?: typeof read
  }>({
    revision: -1,
  })
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!read) {
        return
      }
      try {
        const data = await read(signal)
        signal.throwIfAborted()
        setResult({ data, revision, read })
      } catch (error) {
        const reason: unknown = signal.reason
        if (!signal.aborted || (reason instanceof DOMException && reason.name === 'TimeoutError')) {
          setResult((previous) => ({
            data: previous.read === read ? previous.data : undefined,
            read,
            revision,
            error: (error instanceof Error && error.message) || messages.loadFailed,
          }))
        }
      }
    },
    [read, revision],
  )
  const { invalidate } = useAdminPolling(read ? load : undefined, revision, interval ?? null)
  const refresh = useCallback(() => {
    setRevision((current) => current + 1)
  }, [])
  const acknowledge = useCallback(
    (update: (previous?: T) => T) => {
      setResult((previous) => ({
        ...previous,
        read,
        data: update(previous.read === read ? previous.data : undefined),
      }))
      refresh()
    },
    [read, refresh],
  )
  const refreshing = result.read !== read || result.revision !== revision
  const error = !refreshing && result.error
  const data = result.read === read ? result.data : undefined

  return { data, error, refreshing, refresh, invalidate, acknowledge }
}
