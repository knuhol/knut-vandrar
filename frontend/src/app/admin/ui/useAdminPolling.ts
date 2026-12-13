import { useCallback, useEffect, useRef } from 'react'

const READ_TIMEOUT = 12_000

export function useAdminPolling(
  read: ((signal: AbortSignal) => Promise<void>) | undefined,
  retry: number,
  interval: number | null = 10_000,
) {
  const signal = useRef<AbortSignal>(undefined)
  const pendingRefresh = useRef<() => void>(undefined)
  const invalidate = useCallback(() => pendingRefresh.current?.(), [])
  useEffect(() => {
    if (!read) {
      return
    }
    const load = read
    const lifetime = new AbortController()
    signal.current = lifetime.signal
    let timer: number | undefined
    let deadlineTimer: number | undefined
    let running = false
    let rerun = false

    function scheduleNext() {
      if (lifetime.signal.aborted || (interval !== null && document.hidden)) {
        return
      }
      if (rerun || interval !== null) {
        timer = window.setTimeout(() => void refresh(), rerun ? 0 : (interval ?? 0))
      }
    }

    async function refresh() {
      window.clearTimeout(timer)
      if (running || lifetime.signal.aborted) {
        return
      }
      running = true
      rerun = false
      const deadline = new AbortController()
      deadlineTimer = window.setTimeout(() => {
        deadline.abort(new DOMException('Read timed out', 'TimeoutError'))
      }, READ_TIMEOUT)
      try {
        await load(AbortSignal.any([lifetime.signal, deadline.signal]))
      } finally {
        window.clearTimeout(deadlineTimer)
        running = false
        scheduleNext()
      }
    }

    pendingRefresh.current = () => {
      if (running) {
        rerun = true
      } else if (interval === null || !document.hidden) {
        void refresh()
      }
    }

    function visibilityChanged() {
      if (document.hidden) {
        window.clearTimeout(timer)
      } else {
        void refresh()
      }
    }
    if (interval === null || !document.hidden) {
      void refresh()
    }
    if (interval !== null) {
      document.addEventListener('visibilitychange', visibilityChanged)
    }

    return () => {
      lifetime.abort()
      pendingRefresh.current = undefined
      window.clearTimeout(timer)
      window.clearTimeout(deadlineTimer)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [read, retry, interval])

  return { signal, invalidate }
}
