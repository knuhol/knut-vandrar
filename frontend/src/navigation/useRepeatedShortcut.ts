'use client'

import { useEffect, useEffectEvent } from 'react'

import { allowsPageShortcut } from './keyboardShortcuts'

const REPEAT_WINDOW_MS = 400

export function useRepeatedShortcut(
  key: string,
  run: (newTab: boolean) => void,
  runOnce?: () => void,
) {
  const repeat = useEffectEvent(run)
  const single = useEffectEvent(() => runOnce?.())

  useEffect(() => {
    let timeout: number | undefined
    let page: string
    let shifted: boolean

    function reset() {
      window.clearTimeout(timeout)
      timeout = undefined
    }

    function keyDown(event: KeyboardEvent) {
      if (event.repeat) {
        return
      }
      if (event.key.toLowerCase() !== key || !allowsPageShortcut(event, { allowShift: true })) {
        reset()
        return
      }

      event.preventDefault()
      if (timeout !== undefined && shifted === event.shiftKey && page === window.location.href) {
        reset()
        repeat(shifted)

        return
      }

      reset()
      page = window.location.href
      shifted = event.shiftKey
      timeout = window.setTimeout(() => {
        reset()
        if (!shifted && page === window.location.href) {
          single()
        }
      }, REPEAT_WINDOW_MS)
    }

    window.addEventListener('keydown', keyDown)
    window.addEventListener('blur', reset)
    document.addEventListener('focusin', reset)

    return () => {
      reset()
      document.removeEventListener('focusin', reset)
      window.removeEventListener('blur', reset)
      window.removeEventListener('keydown', keyDown)
    }
  }, [key])
}
