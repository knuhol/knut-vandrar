import { useCallback, useRef, useState } from 'react'

/** Events must see a pending write immediately. Rendered controls use the committed state. */
export function useEditorWriteLock() {
  const active = useRef(false)
  const [visibleLock, setVisibleLock] = useState(false)
  const isLocked = useCallback(() => active.current, [])
  const setLocked = useCallback((next: boolean) => {
    active.current = next
    setVisibleLock(next)
  }, [])

  return { locked: visibleLock, isLocked, setLocked }
}
