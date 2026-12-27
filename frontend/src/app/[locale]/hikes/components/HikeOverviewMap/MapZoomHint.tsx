'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { IconHandFinger } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import styles from './MapZoomHint.module.scss'

export function MapZoomHint({
  text,
  visible,
  panel,
}: {
  text?: string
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

    const align = () => {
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

    align()
    const observer = new ResizeObserver(align)
    observer.observe(surface, { box: 'border-box' })
    observer.observe(information, { box: 'border-box' })

    return () => {
      observer.disconnect()
    }
  }, [panel, visible])

  return (
    <div
      ref={overlay}
      className={styles.hint}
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
