import { useEffect } from 'react'

export function useAdminDirty(report: ((dirty: boolean) => void) | undefined, dirty: boolean) {
  useEffect(() => {
    report?.(dirty)
    return () => report?.(false)
  }, [report, dirty])
}
