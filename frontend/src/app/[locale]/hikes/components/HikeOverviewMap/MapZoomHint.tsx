'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { IconHandFinger } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import styles from './MapZoomHint.module.scss'

export function MapZoomHint({
  text,
  markers,
  visible,
  panel,
}: {
  text?: string
  markers?: RefObject<HTMLDivElement | null>
  visible: boolean
  panel: RefObject<HTMLDivElement | null>
}) {
  const t = useTranslations('Site.hikeCollection')
  const overlay = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const surface = overlay.current
    const prompt = content.current
    const information = panel.current
    if (!visible || !surface || !prompt || !information) {
      return
    }

    const clearPanel = () => {
      // Centre the prompt on the full map whenever the information panel leaves room.
      surface.style.removeProperty('--gesture-inline-clearance')
      surface.style.removeProperty('--gesture-bottom-clearance')
      const body = surface.getBoundingClientRect()
      const copy = prompt.getBoundingClientRect()
      const panelBox = information.getBoundingClientRect()
      if (
        copy.left >= panelBox.right ||
        copy.right <= panelBox.left ||
        copy.top >= panelBox.bottom ||
        copy.bottom <= panelBox.top
      ) {
        return
      }

      if (getComputedStyle(surface).getPropertyValue('--panel-dock').trim() === 'bottom') {
        surface.style.setProperty(
          '--gesture-bottom-clearance',
          `${String(body.bottom - panelBox.top)}px`,
        )
      } else {
        surface.style.setProperty(
          '--gesture-inline-clearance',
          `${String(panelBox.right - body.left)}px`,
        )
      }
    }

    const align = () => {
      prompt.style.removeProperty('translate')
      clearPanel()
      if (!markers?.current) {
        return
      }
      // Keep the production centre position unless a label or cluster would obscure the cue.
      const box = prompt.getBoundingClientRect()
      const viewport = surface.getBoundingClientRect()
      const obstacles = [information, ...markers.current.querySelectorAll('button')]
        .map((element) => element.getBoundingClientRect())
        .filter((rect) => rect.left < box.right && rect.right > box.left)
      function clearance(top: number) {
        const offsets = [
          0,
          ...obstacles.flatMap((rect) => [rect.top - box.bottom - 8, rect.bottom - top + 8]),
        ]

        return offsets
          .sort((a, b) => Math.abs(a) - Math.abs(b))
          .find(
            (dy) =>
              box.top + dy >= viewport.top &&
              box.bottom + dy <= viewport.bottom &&
              obstacles.every((rect) => box.bottom + dy <= rect.top || top + dy >= rect.bottom),
          )
      }
      // The shortest phones may only have room to keep the writing clear of a marker.
      const offset =
        clearance(box.top) ??
        clearance(prompt.querySelector('p')?.getBoundingClientRect().top ?? box.top)
      if (offset) {
        prompt.style.translate = `0 ${String(offset)}px`
      }
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(surface, { box: 'border-box' })
    observer.observe(information, { box: 'border-box' })

    return () => {
      observer.disconnect()
    }
  }, [panel, visible, markers])

  return (
    <div
      ref={overlay}
      className={styles.hint}
      data-locations={markers ? true : undefined}
      data-visible={visible || undefined}
      aria-hidden={!visible}
    >
      <div ref={content} className={styles.content}>
        <div className={styles.gesture} aria-hidden="true">
          <IconHandFinger className={styles.hand} />
        </div>
        <p className={styles.message}>{text ?? t('zoomHint')}</p>
      </div>
    </div>
  )
}
