import { useEffect, useState } from 'react'

import messages from '@/admin/messages/en.json'

export function useEditorRead<T>(read?: (signal: AbortSignal) => Promise<T>) {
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
  const refresh = () => {
    setRevision((current) => current + 1)
  }
  const refreshing = result.revision !== revision
  const error = !refreshing && result.error
  const { data } = result
  return { data, error, refreshing, refresh }
}
