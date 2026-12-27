'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

import { navigateToSection, sectionForHash } from './sectionLink'
import { openShortcutDestination } from './shortcutDestination'
import { useRepeatedShortcut } from './useRepeatedShortcut'

import type { Locale } from '@/i18n/routing'

export function useDraftHikesShortcut(locale?: Locale, navigate?: (href: string) => void) {
  const pathname = usePathname()
  const pending = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [pathname])

  useRepeatedShortcut('d', (newTab, locations) => {
    if (pending.current) {
      return
    }

    const request = new AbortController()
    pending.current = request
    const source = window.location.href
    const endpoint = locale
      ? `/api/admin/draftDestination?locale=${locale}`
      : '/api/admin/draftDestination'

    async function openDrafts() {
      try {
        const response = await fetch(
          locations ? `${endpoint}${locale ? '&' : '?'}locations=1` : endpoint,
          { signal: request.signal },
        )
        if (response.status !== 200) {
          return
        }

        const href = await response.text()
        if (request.signal.aborted || window.location.href !== source) {
          return
        }

        const destination = new URL(href, window.location.origin)
        const section =
          !newTab &&
          destination.pathname === window.location.pathname &&
          sectionForHash(destination.hash)
        if (section) {
          navigateToSection(section, destination.hash)
        } else {
          openShortcutDestination(href, newTab, navigate)
        }
      } catch {
        // Keep the current page if draft availability could not be checked.
      } finally {
        if (pending.current === request) {
          pending.current = null
        }
      }
    }

    void openDrafts()
  })
}
