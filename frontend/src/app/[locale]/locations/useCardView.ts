import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import { responsiveMedia } from '@/config/breakpoints'
import type { LocationCardBody } from '@/components/LocationCard/LocationCard'

export type CardViewMode = 'automatic' | LocationCardBody

const STORAGE_KEY = 'locations-card-view'
const DWELL_SECONDS = 12
const SCROLL_SETTLE_MS = 180
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const HOVER_TARGETS = '[data-location-id], [data-card-view-active], [data-location-filters]'
const FOCUS_TARGETS = '[data-location-results], [data-card-view-active], [data-location-filters]'

function subscribeToMedia(change: () => void) {
  const queries = [responsiveMedia.desktop, responsiveMedia.tablet, REDUCED_MOTION].map((query) =>
    window.matchMedia(query),
  )
  for (const query of queries) {
    query.addEventListener('change', change)
  }

  return () => {
    for (const query of queries) {
      query.removeEventListener('change', change)
    }
  }
}

function viewport() {
  if (window.matchMedia(responsiveMedia.desktop).matches) {
    return 'desktop'
  }

  return window.matchMedia(responsiveMedia.tablet).matches ? 'tablet' : 'phone'
}

function savedMode(): CardViewMode | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'automatic' || saved === 'practical' || saved === 'ratings') {
      return saved
    }
  } catch {
    // The control still works when browser storage is unavailable.
  }

  return null
}

function subscribeToStorage(change: () => void) {
  window.addEventListener('storage', change)
  return () => {
    window.removeEventListener('storage', change)
  }
}

export function useCardView(
  collection: RefObject<HTMLElement | null>,
  results: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  blocked: boolean,
) {
  const width = useSyncExternalStore(subscribeToMedia, viewport, () => 'desktop' as const)
  const reduced = useSyncExternalStore(
    subscribeToMedia,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  )
  const stored = useSyncExternalStore(subscribeToStorage, savedMode, () => null)
  const [chosen, setChosen] = useState<CardViewMode | null>(null)
  const [automaticBody, setAutomaticBody] = useState<LocationCardBody>('practical')
  const preferred = chosen ?? stored ?? (reduced ? 'practical' : 'automatic')
  const mode = width !== 'desktop' && preferred === 'automatic' ? 'practical' : preferred
  const body = mode === 'automatic' ? automaticBody : mode
  const [turn, setTurn] = useState({ body, angle: body === 'ratings' ? 180 : 0 })
  if (turn.body !== body) {
    setTurn({ body, angle: turn.angle + 180 })
  }

  function choose(next: CardViewMode) {
    if (next === 'automatic') {
      setAutomaticBody(body)
    }
    setChosen(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Remember the choice for the current page even without storage.
    }
  }

  useEffect(() => {
    const root = collection.current
    const grid = results.current
    if (!root || !grid || !enabled || blocked || mode !== 'automatic') {
      return
    }
    function inside(target: EventTarget | null, selector: string) {
      return target instanceof Element && Boolean(root?.contains(target.closest(selector)))
    }
    function keyboardFocus(target: EventTarget | null) {
      return (
        document.documentElement.dataset.pointerInput === undefined && inside(target, FOCUS_TARGETS)
      )
    }
    let hovering = Boolean(root.querySelector(':is(' + HOVER_TARGETS + '):hover'))
    let focused = keyboardFocus(document.activeElement)
    let scrollTimer: number | undefined
    let dwell: Animation | undefined

    function stopDwell() {
      if (dwell) {
        dwell.onfinish = null
        dwell.cancel()
        dwell = undefined
      }
    }

    const schedule = () => {
      stopDwell()
      if (!hovering && !focused && scrollTimer === undefined && !document.hidden) {
        // The animation drives both the visible countdown and the next flip.
        dwell = grid.animate(
          [{ '--location-card-progress': '0' }, { '--location-card-progress': '1' }],
          {
            duration: DWELL_SECONDS * 1000,
            fill: 'forwards',
            easing: reduced ? `steps(${String(DWELL_SECONDS)}, end)` : 'linear',
          },
        )
        dwell.onfinish = () => {
          setAutomaticBody((current) => (current === 'practical' ? 'ratings' : 'practical'))
          schedule()
        }
      }
    }

    function scroll() {
      window.clearTimeout(scrollTimer)
      scrollTimer = window.setTimeout(() => {
        scrollTimer = undefined
        schedule()
      }, SCROLL_SETTLE_MS)
      schedule()
    }

    function pointer(event: PointerEvent) {
      if (event.pointerType === 'touch') {
        return
      }
      const next = inside(
        event.type === 'pointerover' ? event.target : event.relatedTarget,
        HOVER_TARGETS,
      )
      if (next !== hovering) {
        hovering = next
        schedule()
      }
    }

    function updateFocus(target: EventTarget | null) {
      const next = keyboardFocus(target)
      if (next !== focused) {
        focused = next
        schedule()
      }
    }

    function focus(event: FocusEvent) {
      updateFocus(event.type === 'focusin' ? event.target : event.relatedTarget)
    }

    // FocusIndicator tracks input changes even when the same radio keeps focus.
    const inputMode = new MutationObserver(() => {
      updateFocus(document.activeElement)
    })
    inputMode.observe(document.documentElement, { attributeFilter: ['data-pointer-input'] })

    root.addEventListener('pointerover', pointer)
    root.addEventListener('pointerout', pointer)
    root.addEventListener('focusin', focus)
    root.addEventListener('focusout', focus)
    document.addEventListener('scroll', scroll, { capture: true, passive: true })
    document.addEventListener('visibilitychange', schedule)
    schedule()

    return () => {
      inputMode.disconnect()
      root.removeEventListener('pointerover', pointer)
      root.removeEventListener('pointerout', pointer)
      root.removeEventListener('focusin', focus)
      root.removeEventListener('focusout', focus)
      document.removeEventListener('scroll', scroll, true)
      document.removeEventListener('visibilitychange', schedule)
      stopDwell()
      window.clearTimeout(scrollTimer)
    }
  }, [blocked, collection, enabled, mode, reduced, results])

  return { width, body, mode, choose, angle: String(turn.angle) + 'deg' }
}
