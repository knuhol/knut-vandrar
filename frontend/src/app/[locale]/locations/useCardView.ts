import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { responsiveMedia } from '@/config/breakpoints'
import type { LocationCardBody } from '@/components/LocationCard/LocationCard'

export type CardViewMode = 'automatic' | LocationCardBody

const STORAGE_KEY = 'locations-card-view'
const DWELL_SECONDS = 12
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const HOVER_TARGETS = '[data-card-view-active], [data-location-filters]'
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
  const turn = useRef<{ body: LocationCardBody; angle: number }>({ body: 'practical', angle: 0 })

  useLayoutEffect(() => {
    const grid = results.current
    const previous = turn.current
    if (!grid || previous.body === body) {
      return
    }

    const current = Number.parseFloat(
      getComputedStyle(grid).getPropertyValue('--location-card-turn'),
    )
    // If the card is still approaching its target, return to the previous face.
    const angle = previous.angle + (current < previous.angle ? -180 : 180)
    turn.current = { body, angle }
    grid.style.setProperty('--location-card-turn', String(angle) + 'deg')
  }, [body, results])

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
    let dwell: Animation | undefined

    function stopDwell() {
      if (dwell) {
        dwell.onfinish = null
        dwell.cancel()
        dwell = undefined
      }
    }

    const syncDwell = () => {
      if (hovering || focused || document.hidden) {
        stopDwell()
      } else if (!dwell) {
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
          stopDwell()
          setAutomaticBody((current) => (current === 'practical' ? 'ratings' : 'practical'))
          syncDwell()
        }
      }
    }

    function updateHover(next: boolean) {
      if (next !== hovering) {
        hovering = next
        syncDwell()
      }
    }

    function pointer(event: PointerEvent) {
      // Scrolling can dispatch pointer events at the unchanged cursor position.
      if (event.pointerType !== 'touch' && (event.movementX || event.movementY)) {
        updateHover(inside(event.target, HOVER_TARGETS))
      }
    }

    function clearHover() {
      updateHover(false)
    }

    function updateFocus(target: EventTarget | null) {
      const next = keyboardFocus(target)
      if (next !== focused) {
        focused = next
        syncDwell()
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

    document.addEventListener('pointermove', pointer, { passive: true })
    document.documentElement.addEventListener('pointerleave', clearHover)
    document.addEventListener('scroll', clearHover, { capture: true, passive: true })
    root.addEventListener('focusin', focus)
    root.addEventListener('focusout', focus)
    document.addEventListener('visibilitychange', syncDwell)
    syncDwell()

    return () => {
      inputMode.disconnect()
      document.removeEventListener('pointermove', pointer)
      document.documentElement.removeEventListener('pointerleave', clearHover)
      document.removeEventListener('scroll', clearHover, true)
      root.removeEventListener('focusin', focus)
      root.removeEventListener('focusout', focus)
      document.removeEventListener('visibilitychange', syncDwell)
      stopDwell()
    }
  }, [blocked, collection, enabled, mode, reduced, results])

  return { width, body, mode, choose }
}
