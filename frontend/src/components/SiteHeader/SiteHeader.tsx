'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react'

import { useHikeActivity } from '../HikeActivity'
import { useReadingNavigation } from '../ReadingNavigation'
import styles from './SiteHeader.module.scss'

export function SiteHeader({
  brand,
  brandIcon,
  navigation,
  languages,
  hikeAction,
}: {
  brand: ReactNode
  brandIcon?: ReactNode
  navigation: ReactNode
  languages: ReactNode
  hikeAction?: ReactNode
}) {
  const pathname = usePathname()
  const header = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const { active, siteMenuOpen, setSiteMenuOpen, setSlot } = useReadingNavigation()
  const t = useTranslations('Site')
  const showHikeAction = Boolean(useHikeActivity()) && Boolean(hikeAction)
  const reading = active && !siteMenuOpen

  useEffect(() => {
    const element = header.current
    if (!element) {
      return
    }
    const main = element.parentElement?.querySelector(':scope > main')
    let frame: number | undefined

    const updateSurface = () => {
      frame = undefined
      const backdrop = main?.querySelector('[data-header-backdrop]')
      const backdropBottom = backdrop?.getBoundingClientRect().bottom ?? Infinity
      element.toggleAttribute('data-header-backdrop-passed', backdropBottom <= element.offsetHeight)
    }

    const scheduleSurface = () => {
      frame ??= window.requestAnimationFrame(updateSurface)
    }

    const updateHeight = () => {
      const height = element.getBoundingClientRect().height
      document.documentElement.style.setProperty('--header-height', `${String(height)}px`)
      scheduleSurface()
    }

    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    observer.observe(element)
    window.addEventListener('scroll', scheduleSurface, { passive: true })
    if (main) {
      observer.observe(main)
    }

    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', scheduleSurface)
      if (frame !== undefined) {
        window.cancelAnimationFrame(frame)
      }
    }
  }, [pathname])

  useEffect(() => {
    if (!siteMenuOpen) {
      return
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSiteMenuOpen(false)
        menuButton.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('keydown', dismiss)

    return () => {
      document.removeEventListener('keydown', dismiss)
    }
  }, [siteMenuOpen, setSiteMenuOpen])

  return (
    <header
      ref={header}
      data-site-header
      className={`${styles.surface} ${active ? styles.hasContextualNavigation : ''} ${showHikeAction ? styles.hasHikeAction : ''}`}
    >
      <div className={styles.frame}>
        <div className={styles.brand}>
          <div className={styles.brandFull}>{brand}</div>
          <div className={styles.brandIcon}>{brandIcon ?? brand}</div>
        </div>
        {showHikeAction && <div className={styles.hikeAction}>{hikeAction}</div>}
        {/* A clipped track can slide without becoming a second horizontal scroll container. */}
        <div className={styles.viewport}>
          <div className={`${styles.track} ${reading ? styles.trackReading : ''}`}>
            <div
              inert={reading}
              aria-hidden={reading ? true : undefined}
              className={`${styles.pane} ${styles.mainPane} ${reading ? styles.inactive : ''}`}
            >
              {navigation}
              {languages}
            </div>
            <div
              ref={setSlot}
              id="header-submenu"
              inert={!reading}
              aria-hidden={!reading ? true : undefined}
              className={`${styles.pane} ${styles.readingPane} ${!reading ? styles.inactive : ''}`}
            />
          </div>
        </div>
        <button
          ref={menuButton}
          inert={!active}
          aria-hidden={!active ? true : undefined}
          type="button"
          aria-label={t(reading ? 'showMainMenu' : 'showSubmenu')}
          aria-controls="header-submenu"
          aria-expanded={reading}
          onClick={() => {
            setSiteMenuOpen(!siteMenuOpen)
          }}
          className={`${styles.switcher} ${!active ? styles.switcherHidden : ''}`}
        >
          {reading ? (
            <IconArrowRight className={styles.switchIcon} aria-hidden="true" />
          ) : (
            <IconArrowLeft className={styles.switchIcon} aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  )
}
