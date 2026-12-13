'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

import {
  handleAnchorClick,
  handleSectionPointerDown,
  sectionForHash,
} from '@/navigation/sectionLink'
import { cancelPageScroll, scrollToElement } from '@/navigation/motion'

export function PageMotion() {
  const pathname = usePathname()
  const previousPath = useRef(pathname)

  useEffect(() => {
    function click(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (anchor instanceof HTMLAnchorElement) {
        handleAnchorClick(event, anchor)
      }
    }
    function pointerDown(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (anchor instanceof HTMLAnchorElement) {
        handleSectionPointerDown(event, anchor)
      }
    }
    function hashChange() {
      const element = sectionForHash(window.location.hash)
      if (element) {
        void scrollToElement(element, { anchor: true })
      }
    }
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined
    const restoring =
      previousPath.current === pathname &&
      (navigation?.type === 'reload' || navigation?.type === 'back_forward')
    previousPath.current = pathname
    // Let history restoration keep the reading position even when the URL has a fragment.
    const frame = restoring ? undefined : requestAnimationFrame(hashChange)
    document.addEventListener('mousedown', pointerDown, true)
    // Let controls (including dropdown items) finish selection before canceling
    // the browser's anchor jump. Capture would prevent their default close action.
    document.addEventListener('click', click)
    window.addEventListener('hashchange', hashChange)
    window.addEventListener('wheel', cancelPageScroll, { passive: true })
    window.addEventListener('touchstart', cancelPageScroll, { passive: true })
    // Cancel previous motion before controls handle the key and start a new scroll.
    window.addEventListener('keydown', cancelPageScroll, true)

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame)
      }
      cancelPageScroll()
      document.removeEventListener('mousedown', pointerDown, true)
      document.removeEventListener('click', click)
      window.removeEventListener('hashchange', hashChange)
      window.removeEventListener('wheel', cancelPageScroll)
      window.removeEventListener('touchstart', cancelPageScroll)
      window.removeEventListener('keydown', cancelPageScroll, true)
    }
  }, [pathname])

  return null
}
