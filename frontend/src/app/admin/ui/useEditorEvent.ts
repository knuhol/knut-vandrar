import { useCallback, useLayoutEffect, useRef } from 'react'

/** Give memoized controls the latest committed owner callback without changing their props. */
export function useEditorEvent<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const committed = useRef(callback)
  useLayoutEffect(() => {
    committed.current = callback
  }, [callback])

  return useCallback((...args: Args) => committed.current(...args), [])
}
