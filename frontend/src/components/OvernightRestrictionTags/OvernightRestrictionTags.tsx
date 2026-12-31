'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { IconAlertTriangle, IconChevronDown } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import styles from './OvernightRestrictionTags.module.scss'
import panelStyles from '@/components/PopoverPanel/PopoverPanel.module.scss'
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

function pointerInGap(event: PointerEvent, button: HTMLButtonElement, panel: HTMLDivElement) {
  const { clientX, clientY } = event
  const anchor = button.getBoundingClientRect()
  const popup = panel.getBoundingClientRect()

  return (
    clientX >= Math.max(anchor.left, popup.left) &&
    clientX <= Math.min(anchor.right, popup.right) &&
    clientY >= Math.min(anchor.bottom, popup.bottom) &&
    clientY <= Math.max(anchor.top, popup.top)
  )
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
      if (!path.includes(button) && !path.includes(panel) && !pointerInGap(event, button, panel)) {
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

    panel.showPopover()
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
      panel.hidePopover()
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

  return (
    <ul className={styles.tags}>
      {visibleRestrictions.map((restriction) => {
        const open = active?.restriction === restriction
        const panelId = `${id}-${restriction}`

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
                if (event.pointerType === 'mouse' && !open) {
                  setActive({ restriction, button: event.currentTarget, mode: 'hover' })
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
            <div
              className={`${styles.popover} ${panelStyles.panel}`}
              id={panelId}
              ref={open ? openPanel : undefined}
              popover="manual"
            >
              <div className={panelStyles.copy}>
                <p className={panelStyles.description}>{t(`${restriction}.description`)}</p>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
