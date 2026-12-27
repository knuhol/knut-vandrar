'use client'

import { useEffect, useEffectEvent } from 'react'

import { allowsPageShortcut } from './keyboardShortcuts'

const REPEAT_WINDOW_MS = 400

export function useRepeatedShortcut(
  key: string,
  run: (newTab: boolean, prefixed?: boolean) => void,
  runOnce?: () => void,
) {
  const repeat = useEffectEvent(run)
  const single = useEffectEvent(() => runOnce?.())

  useEffect(() => {
    let timeout: number | undefined
    let page: string
    let shifted: boolean
    let prefixed = false
    let first = false

    function reset() {
      window.clearTimeout(timeout)
      timeout = undefined
      prefixed = false
      first = false
    }

    function keyDown(event: KeyboardEvent) {
      if (event.repeat) {
        return
      }
      if (key === 'd' && event.key === ' ' && allowsPageShortcut(event)) {
        reset()
        prefixed = true
        page = window.location.href
        timeout = window.setTimeout(reset, REPEAT_WINDOW_MS)
        shifted = event.shiftKey

        return
      }
      if (event.key.toLowerCase() !== key || !allowsPageShortcut(event, { allowShift: true })) {
        reset()
        return
      }

      event.preventDefault()
      if (
        first &&
        timeout !== undefined &&
        shifted === event.shiftKey &&
        page === window.location.href
      ) {
        const locations = prefixed
        reset()
        if (locations) {
          repeat(shifted, true)
        } else {
          repeat(shifted)
        }

        return
      }

      const prefix = prefixed && page === window.location.href
      reset()
      prefixed = prefix
      first = true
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
