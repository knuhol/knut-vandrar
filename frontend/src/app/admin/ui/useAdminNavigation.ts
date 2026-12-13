import { useCallback, useEffect, useRef } from 'react'

import type { AdminNavigation } from './useAdminNavigate'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { adminRoute } from '@/admin/routes'

type Entry = { session: number; index: number }
type HistoryState = Record<string, unknown> & { adminEntry?: Entry }

function sameEditor(left: URL, right: URL) {
  return (
    left.origin === right.origin && left.pathname === right.pathname && left.search === right.search
  )
}

function stateEntry(state: HistoryState | null): Entry | undefined {
  return state?.adminEntry
}

function navigationIndex() {
  const index = (window as Partial<Window>).navigation?.currentEntry?.index
  return index !== undefined && index >= 0 ? index : undefined
}

export function useAdminNavigation(
  isDirty: () => boolean,
  clearDirty: () => void,
  navigateTo?: AdminNavigation,
) {
  const confirming = useRef(false)
  const confirmLeave = useCallback(async () => {
    if (confirming.current) {
      return false
    }
    if (!isDirty()) {
      return true
    }
    confirming.current = true
    try {
      return await confirmAdmin('discard', messages.discardUnsavedChanges)
    } finally {
      confirming.current = false
    }
  }, [isDirty])

  const navigate = useCallback<AdminNavigation>(
    (href, options) => {
      const next = new URL(href, window.location.href)
      const previous = new URL(window.location.href)
      if (next.href === previous.href) {
        return
      }
      if (sameEditor(previous, next)) {
        const method = options?.replace ? 'replaceState' : 'pushState'
        window.history[method](window.history.state, '', next)
        window.dispatchEvent(
          new HashChangeEvent('hashchange', { oldURL: previous.href, newURL: next.href }),
        )

        return
      }
      async function proceed() {
        if (!options?.persisted && !(await confirmLeave())) {
          return
        }
        clearDirty()
        if (
          navigateTo &&
          next.origin === previous.origin &&
          /^\/admin(?:\/|$)/.test(next.pathname) &&
          adminRoute(next.pathname.split('/').slice(2))
        ) {
          navigateTo(next.pathname + next.search + next.hash, options)
        } else if (options?.replace) {
          window.location.replace(next)
        } else {
          window.location.assign(next)
        }
      }
      void proceed()
    },
    [clearDirty, confirmLeave, navigateTo],
  )

  useEffect(() => {
    const history = window.history
    const push = history.pushState.bind(history)
    const replace = history.replaceState.bind(history)
    let current = {
      entry: stateEntry(history.state as HistoryState | null) ?? { session: Date.now(), index: 0 },
      index: navigationIndex(),
      url: new URL(window.location.href),
    }
    replace({ ...history.state, adminEntry: current.entry }, '')
    let traversal: { delta: number; restored: boolean } | undefined
    let mounted = true

    function pushState(state: HistoryState | null, unused: string, url?: string | URL | null) {
      if (!mounted) {
        push(state, unused, url)
        return
      }
      const entry = { ...current.entry, index: current.entry.index + 1 }
      push({ ...state, adminEntry: entry }, unused, url)
      current = { entry, index: navigationIndex(), url: new URL(window.location.href) }
    }
    function replaceState(state: HistoryState | null, unused: string, url?: string | URL | null) {
      if (!mounted) {
        replace(state, unused, url)
        return
      }
      replace({ ...state, adminEntry: current.entry }, unused, url)
      current = { ...current, index: navigationIndex(), url: new URL(window.location.href) }
    }
    history.pushState = pushState
    history.replaceState = replaceState

    function onHistory(event: PopStateEvent) {
      const target = new URL(window.location.href)
      const entry = stateEntry(event.state as HistoryState | null)
      const index = navigationIndex()

      let delta
      if (index !== undefined && current.index !== undefined) {
        delta = index - current.index
      } else if (entry?.session === current.entry.session) {
        delta = entry.index - current.entry.index
      }

      if (traversal && delta === 0) {
        event.stopImmediatePropagation()
        if (!traversal.restored) {
          const attempt = traversal
          attempt.restored = true
          async function resume() {
            const allowed = await confirmLeave()
            if (!mounted || traversal !== attempt) {
              return
            }
            traversal = undefined
            if (allowed) {
              clearDirty()
              history.go(attempt.delta)
            }
          }
          void resume()
        }

        return
      }
      if (delta && (traversal || (isDirty() && !sameEditor(current.url, target)))) {
        event.stopImmediatePropagation()
        traversal ??= { delta, restored: false }
        history.go(-delta)

        return
      }
      current = { entry: entry ?? current.entry, index, url: target }
    }

    function onHash(event: HashChangeEvent) {
      if (traversal || (isDirty() && !sameEditor(current.url, new URL(event.newURL)))) {
        event.stopImmediatePropagation()
      }
    }

    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return
      }
      const link = event.target.closest<HTMLAnchorElement>('a[href]')
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) {
        return
      }
      const next = new URL(link.href)
      if (
        !['http:', 'https:'].includes(next.protocol) ||
        (sameEditor(current.url, next) && link.dataset.adminSectionLink !== undefined)
      ) {
        return
      }
      event.preventDefault()
      if (isDirty() && !sameEditor(current.url, next)) {
        event.stopPropagation()
        link.focus({ preventScroll: true })
      }
      navigate(next.href)
    }

    function beforeUnload(event: BeforeUnloadEvent) {
      if (isDirty()) {
        event.preventDefault()
      }
    }

    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onHistory, true)
    window.addEventListener('hashchange', onHash, true)
    window.addEventListener('beforeunload', beforeUnload)

    return () => {
      mounted = false
      if (history.pushState === pushState) {
        history.pushState = push
      }
      if (history.replaceState === replaceState) {
        history.replaceState = replace
      }
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onHistory, true)
      window.removeEventListener('hashchange', onHash, true)
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [clearDirty, confirmLeave, isDirty, navigate])

  return { navigate, confirmLeave }
}
