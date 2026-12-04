import { useCallback, useEffect, useRef, useState } from 'react'

import messages from '@/admin/messages/en.json'

export function useEditorRead<T>(read?: (signal: AbortSignal) => Promise<T>) {
  const active = useRef<AbortController>(null)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ data?: T; error?: string; revision: number }>({
    revision: -1,
  })
  useEffect(() => {
    if (!read) {
      return
    }
    const loadRecord = read
    const controller = new AbortController()
    active.current = controller
    async function load() {
      try {
        const data = await loadRecord(controller.signal)
        if (!controller.signal.aborted) {
          setResult({ data, revision })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult((previous) => ({
            ...previous,
            revision,
            error: error instanceof Error ? error.message : messages.loadFailed,
          }))
        }
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [read, revision])
  const refresh = useCallback(() => {
    active.current?.abort()
    setRevision((current) => current + 1)
  }, [])
  const acknowledge = useCallback(
    (update: (previous?: T) => T) => {
      setResult((previous) => ({ ...previous, data: update(previous.data) }))
      refresh()
    },
    [refresh],
  )
  const refreshing = result.revision !== revision
  const error = !refreshing && result.error
  const { data } = result
  return { data, error, refreshing, refresh, acknowledge }
}
