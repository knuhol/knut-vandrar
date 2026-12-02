import { useEffect, useRef } from 'react'

export function useAdminPolling(
  read: (signal: AbortSignal) => Promise<void>,
  retry: number,
  interval = 10_000,
) {
  const signal = useRef<AbortSignal>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    signal.current = controller.signal
    let timer: number
    let running = false
    async function refresh() {
      if (running) {
        return
      }
      running = true
      window.clearTimeout(timer)
      try {
        await read(controller.signal)
      } finally {
        running = false
        if (!controller.signal.aborted) {
          timer = window.setTimeout(() => void refresh(), interval)
        }
      }
    }
    function visible() {
      if (document.visibilityState === 'visible') {
        void refresh()
      }
    }
    void refresh()
    document.addEventListener('visibilitychange', visible)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [read, retry, interval])
  return signal
}
