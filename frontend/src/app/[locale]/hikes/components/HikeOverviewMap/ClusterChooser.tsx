'use client'

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconX } from '@tabler/icons-react'
import type { Map } from 'maplibre-gl'

import { chooserPlacement } from './chooserPlacement'
import styles from './HikeOverviewMap.module.scss'

export function ClusterChooser({
  anchor,
  locations,
  map,
  title,
  closeLabel,
  onDismiss,
  children,
}: {
  locations?: boolean
  anchor: HTMLButtonElement
  map: Map
  title: string
  closeLabel: string
  onDismiss: (restoreFocus: boolean) => void
  children: ReactNode
}) {
  const heading = useId()
  const viewport = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const entries = useRef<HTMLDivElement>(null)
  const items = useRef<HTMLUListElement>(null)

  useLayoutEffect(() => {
    const root = viewport.current
    const surface = dialog.current
    const list = entries.current
    const content = items.current
    if (!root || !surface || !list || !content) {
      return
    }
    const owner = anchor.ownerDocument
    const view = owner.defaultView
    const visual = view?.visualViewport
    let frame = 0
    const preferredWidth = surface.getBoundingClientRect().width
    const inset = Number.parseFloat(getComputedStyle(surface).getPropertyValue('--chooser-margin'))
    const gap = inset * 1.5

    function update() {
      frame = 0
      if (!root || !surface || !list || !content || !anchor.isConnected) {
        onDismiss(false)
        return
      }
      const safe = root.getBoundingClientRect()
      const cluster = anchor.getBoundingClientRect()
      const left = Math.max(safe.left, visual?.offsetLeft ?? 0)
      const top = Math.max(safe.top, visual?.offsetTop ?? 0)
      const right = Math.min(safe.right, (visual?.offsetLeft ?? 0) + (visual?.width ?? safe.right))
      const bottom = Math.min(
        safe.bottom,
        (visual?.offsetTop ?? 0) + (visual?.height ?? safe.bottom),
      )
      const originX = (cluster.left + cluster.right) / 2
      const originY = (cluster.top + cluster.bottom) / 2
      if (originX < left || originX > right || originY < top || originY > bottom) {
        onDismiss(false)
        return
      }
      const placement = chooserPlacement(
        { left: left + inset, top: top + inset, right: right - inset, bottom: bottom - inset },
        cluster,
        preferredWidth,
        surface.getBoundingClientRect().height -
          list.getBoundingClientRect().height +
          content.getBoundingClientRect().height,
        gap,
      )
      if (!placement) {
        onDismiss(false)
        return
      }
      const { side, left: x, top: y, width, height, tipX, tipY, angle } = placement
      surface.style.setProperty('--chooser-x', `${String(x)}px`)
      surface.style.setProperty('--chooser-y', `${String(y)}px`)
      surface.style.setProperty('--chooser-width', `${String(width)}px`)
      surface.style.setProperty('--chooser-height', `${String(height)}px`)
      surface.style.setProperty('--chooser-tip-x', `${String(tipX)}px`)
      surface.style.setProperty('--chooser-tip-y', `${String(tipY)}px`)
      surface.style.setProperty('--chooser-tip-angle', `${String(angle)}rad`)
      surface.dataset.side = side
    }

    function schedule() {
      frame ||= requestAnimationFrame(update)
    }

    function dismissOutside(event: PointerEvent) {
      const path = event.composedPath()
      if (!path.includes(anchor) && surface && !path.includes(surface)) {
        onDismiss(false)
      }
    }

    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onDismiss(true)
      }
    }

    update()
    close.current?.focus({ preventScroll: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(root)
    observer.observe(anchor)
    observer.observe(surface)
    const movement = map.on('move', schedule)
    const resize = map.on('resize', schedule)
    view?.addEventListener('scroll', schedule, { passive: true })
    visual?.addEventListener('scroll', schedule, { passive: true })
    visual?.addEventListener('resize', schedule)
    owner.addEventListener('pointerdown', dismissOutside)
    owner.addEventListener('keydown', dismissOnEscape, true)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      movement.unsubscribe()
      resize.unsubscribe()
      view?.removeEventListener('scroll', schedule)
      visual?.removeEventListener('scroll', schedule)
      visual?.removeEventListener('resize', schedule)
      owner.removeEventListener('pointerdown', dismissOutside)
      owner.removeEventListener('keydown', dismissOnEscape, true)
    }
  }, [anchor, map, onDismiss])

  return createPortal(
    <div className={styles.chooserViewport} ref={viewport}>
      <div
        className={styles.chooserPopup}
        data-locations={locations || undefined}
        ref={dialog}
        role="dialog"
        aria-labelledby={heading}
      >
        <div className={styles.chooser}>
          <h2 id={heading}>{title}</h2>
          <button
            className={styles.chooserClose}
            data-keyboard-focus-only=""
            ref={close}
            type="button"
            aria-label={closeLabel}
            onClick={() => {
              onDismiss(true)
            }}
          >
            <IconX aria-hidden="true" />
          </button>
          <div className={styles.chooserEntries} ref={entries}>
            <ul ref={items}>{children}</ul>
          </div>
        </div>
      </div>
    </div>,
    anchor.closest('dialog') ?? anchor.ownerDocument.body,
  )
}
