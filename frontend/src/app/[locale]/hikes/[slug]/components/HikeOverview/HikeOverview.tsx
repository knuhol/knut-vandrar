'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { IconArrowDown } from '@tabler/icons-react'

import styles from './HikeOverview.module.scss'

import { motionDuration } from '@/navigation/motion'

export function HikeOverview({ map, children }: { map?: ReactNode; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = useState(false)
  const [moreBelow, setMoreBelow] = useState(false)
  const t = useTranslations('Site')

  useEffect(() => {
    const element = viewport.current
    const contents = content.current
    if (!element || !contents) {
      return
    }
    function update() {
      if (!element) {
        return
      }
      setOverflowing(element.scrollHeight > element.clientHeight + 1)
      setMoreBelow(element.scrollHeight - element.clientHeight - element.scrollTop > 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    observer.observe(contents)
    element.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', update)
    }
  }, [])

  return (
    <div id="resources" className={map ? `${styles.recess} ${styles.withMap}` : styles.recess}>
      {map}
      <div className={styles.sidebar}>
        <div
          ref={viewport}
          className={styles.viewport}
          tabIndex={overflowing ? 0 : undefined}
          role={overflowing ? 'region' : undefined}
          aria-label={overflowing ? t('hikeFacts') : undefined}
        >
          <div ref={content} className={styles.content}>
            {children}
          </div>
        </div>
        {moreBelow && (
          <div className={styles.hint}>
            <button
              type="button"
              className={styles.more}
              onClick={() => {
                const element = viewport.current
                if (element) {
                  element.scrollBy({
                    top: element.clientHeight * 0.75,
                    behavior: motionDuration(element) ? 'smooth' : 'instant',
                  })
                }
              }}
            >
              {t('scrollForMore')}
              <IconArrowDown className={styles.moreIcon} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
