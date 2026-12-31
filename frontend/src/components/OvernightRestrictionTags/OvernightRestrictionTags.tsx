'use client'

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { IconAlertTriangle, IconChevronDown } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import styles from './OvernightRestrictionTags.module.scss'
import type { TrailDetails } from '@/hiking/details'

type Restriction = TrailDetails['overnightRestrictions'][number]

const RESTRICTION_ORDER: readonly Restriction[] = [
  'campingRestrictions',
  'feesMayApply',
  'bookingRequired',
]
const PANEL_GAP = 12
const VIEWPORT_INSET = 8

type OpenTag = {
  restriction: Restriction
  button: HTMLButtonElement
  mode: 'hover' | 'focus' | 'press'
}

function placePanel(button: HTMLButtonElement, panel: HTMLDivElement) {
  const viewport = window.visualViewport
  const { clientWidth, clientHeight } = document.documentElement
  const width = viewport?.width ?? clientWidth
  const height = viewport?.height ?? clientHeight
  const left = (viewport?.offsetLeft ?? 0) + VIEWPORT_INSET
  const top = (viewport?.offsetTop ?? 0) + VIEWPORT_INSET
  const right = left + width - 2 * VIEWPORT_INSET
  const bottom = top + height - 2 * VIEWPORT_INSET

  panel.style.maxWidth = `${String(right - left)}px`
  panel.style.maxHeight = `${String(bottom - top)}px`
  const anchor = button.getBoundingClientRect()
  const size = panel.getBoundingClientRect()
  const below = anchor.bottom + PANEL_GAP
  const above = anchor.top - PANEL_GAP - size.height
  const y = below + size.height <= bottom ? below : above

  panel.style.left = `${String(Math.max(left, Math.min(anchor.left, right - size.width)))}px`
  panel.style.top = `${String(Math.max(top, Math.min(y, bottom - size.height)))}px`
  const anchorVisible = anchor.bottom > top && anchor.top < bottom
  panel.style.visibility = anchorVisible ? 'visible' : 'hidden'
}

function pointerTowardPanel(
  event: PointerEvent,
  button: HTMLButtonElement,
  panel: HTMLDivElement,
  gapOnly = false,
) {
  const { clientX, clientY } = event
  const anchor = button.getBoundingClientRect()
  const popup = panel.getBoundingClientRect()
  const overPanel =
    clientX >= popup.left &&
    clientX <= popup.right &&
    clientY >= popup.top &&
    clientY <= popup.bottom
  if (!gapOnly && overPanel) {
    return true
  }

  const below = popup.top >= anchor.bottom
  if (!below && popup.bottom > anchor.top) {
    return false
  }

  const panelEdge = below ? popup.top : popup.bottom
  const tagEdge = below ? anchor.bottom : anchor.top
  const oppositeTagEdge = below ? anchor.top : anchor.bottom
  if (
    gapOnly &&
    (clientY < Math.min(tagEdge, panelEdge) || clientY > Math.max(tagEdge, panelEdge))
  ) {
    return false
  }

  // Widen from the tag to the panel so diagonal movement can leave the side of the tag.
  const progress = (clientY - oppositeTagEdge) / (panelEdge - oppositeTagEdge)
  const left = Math.min(anchor.left, anchor.left + (popup.left - anchor.left) * progress)
  const right = Math.max(anchor.right, anchor.right + (popup.right - anchor.right) * progress)

  return progress >= 0 && progress <= 1 && clientX >= left && clientX <= right
}

export function OvernightRestrictionTags({
  restrictions,
}: {
  restrictions: readonly Restriction[]
}) {
  const t = useTranslations('Site.practicalities.restrictions')
  const id = useId()
  const openPanel = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<OpenTag | null>(null)

  useLayoutEffect(() => {
    const panel = openPanel.current
    if (!active || !panel) {
      return
    }
    const { button, mode } = active

    function dismissHover() {
      setActive((current) => (current === active ? null : current))
    }

    const trackMouse = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') {
        return
      }
      const path = event.composedPath()
      if (
        !path.includes(button) &&
        !path.includes(panel) &&
        !pointerTowardPanel(event, button, panel)
      ) {
        dismissHover()
      }
    }

    const dismissOutside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (!path.includes(button) && !path.includes(panel)) {
        setActive(null)
      }
    }

    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        setActive(null)
      }
    }

    const reposition = () => {
      placePanel(button, panel)
    }

    reposition()

    const observer = new ResizeObserver(reposition)
    observer.observe(button)
    observer.observe(panel)
    window.addEventListener('scroll', reposition, { capture: true, passive: true })
    window.addEventListener('resize', reposition)
    window.visualViewport?.addEventListener('scroll', reposition)
    window.visualViewport?.addEventListener('resize', reposition)
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    if (mode === 'hover') {
      document.addEventListener('pointermove', trackMouse, { passive: true })
      document.documentElement.addEventListener('pointerleave', dismissHover)
    }

    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
      window.visualViewport?.removeEventListener('scroll', reposition)
      window.visualViewport?.removeEventListener('resize', reposition)
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
      document.removeEventListener('pointermove', trackMouse)
      document.documentElement.removeEventListener('pointerleave', dismissHover)
    }
  }, [active])

  const visibleRestrictions = RESTRICTION_ORDER.filter((restriction) =>
    restrictions.includes(restriction),
  )
  if (visibleRestrictions.length === 0) {
    return null
  }

  function openOnHover(event: ReactPointerEvent<HTMLButtonElement>, restriction: Restriction) {
    if (event.pointerType !== 'mouse' || active?.restriction === restriction) {
      return
    }
    const panel = openPanel.current
    const crossingToPanel =
      active?.mode === 'hover' &&
      panel &&
      pointerTowardPanel(event.nativeEvent, active.button, panel, true)

    if (!crossingToPanel) {
      setActive({ restriction, button: event.currentTarget, mode: 'hover' })
    }
  }

  return (
    <ul className={styles.tags}>
      {visibleRestrictions.map((restriction) => {
        const open = active?.restriction === restriction
        const panelId = `${id}-${restriction}`
        const description = t(`${restriction}.description`)

        return (
          <li key={restriction}>
            <button
              type="button"
              className={styles.tag}
              data-keyboard-focus-only=""
              aria-expanded={open}
              aria-controls={panelId}
              aria-describedby={panelId}
              onPointerEnter={(event) => {
                openOnHover(event, restriction)
              }}
              onPointerMove={(event) => {
                // A wrapped tag can share part of the gap with the open panel.
                if (active?.mode === 'hover') {
                  openOnHover(event, restriction)
                }
              }}
              onFocus={(event) => {
                const button = event.currentTarget
                if (
                  button.matches(':focus-visible') &&
                  document.documentElement.dataset.pointerInput === undefined
                ) {
                  setActive({ restriction, button, mode: 'focus' })
                }
              }}
              onBlur={() => {
                if (open && active.mode === 'focus') {
                  setActive(null)
                }
              }}
              onClick={(event) => {
                if (open && (active.mode !== 'hover' || event.detail === 0)) {
                  setActive(null)
                } else {
                  const mode = event.detail === 0 ? 'focus' : 'press'
                  setActive({ restriction, button: event.currentTarget, mode })
                }
              }}
            >
              <IconAlertTriangle className={styles.warning} aria-hidden="true" />
              <span>{t(`${restriction}.label`)}</span>
              <IconChevronDown className={styles.chevron} aria-hidden="true" />
            </button>
            {open ? (
              createPortal(
                <div className={styles.popover} id={panelId} ref={openPanel}>
                  <p className={styles.copy}>{description}</p>
                </div>,
                document.body,
              )
            ) : (
              <p id={panelId} hidden>
                {description}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
