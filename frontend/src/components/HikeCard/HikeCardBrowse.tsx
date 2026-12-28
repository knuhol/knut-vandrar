'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react'

import styles from './HikeCard.module.scss'
import { BrowseMediaVisible } from './HikeBrowsePhoto'

import { Button } from '@/components/Button/Button'

const COVER_LOAD_MARGIN = '500px 0px'

export function HikeCardBrowse({
  children,
  label,
  locations = false,
}: {
  children: ReactNode
  label: string
  locations?: boolean
}) {
  const t = useTranslations('Site.hikeCollection')
  const site = useTranslations('Site')
  const viewport = useRef<HTMLDivElement>(null)
  const [mediaVisible, setMediaVisible] = useState(false)
  const [range, setRange] = useState({ first: 1, last: 1, total: 0, cardsPerPage: 1 })

  useEffect(() => {
    const element = viewport.current
    if (!element) {
      return
    }
    if (typeof IntersectionObserver === 'undefined') {
      queueMicrotask(() => {
        setMediaVisible(true)
      })
      return
    }

    // Let the browser load covers normally once the carousel is near the viewport.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setMediaVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: COVER_LOAD_MARGIN },
    )
    observer.observe(element)

    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const element = viewport.current
    const grid = element?.querySelector(`.${styles.grid}`)
    if (!element || !grid) {
      return
    }

    const update = () => {
      const boundary = element.getBoundingClientRect()
      const cards = [...element.querySelectorAll('a')]
      const visible = cards.flatMap((card, index) => {
        const { left, right, width } = card.getBoundingClientRect()
        const overlap = Math.min(right, boundary.right) - Math.max(left, boundary.left)

        return overlap >= width / 2 ? [index + 1] : []
      })
      const columns = getComputedStyle(grid).getPropertyValue('--hike-grid-columns')
      setRange({
        first: visible[0] ?? 1,
        last: visible.at(-1) ?? 1,
        total: cards.length,
        cardsPerPage: Number.parseInt(columns, 10) || 1,
      })
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    element.addEventListener('scroll', update, { passive: true })

    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', update)
    }
  }, [children])

  function step(direction: -1 | 1) {
    const element = viewport.current
    const cards = element?.querySelectorAll('a')
    const card = cards?.item(range.first - 1 + direction)
    if (element && card) {
      element.scrollTo({
        left: card.offsetLeft - element.querySelectorAll('a')[0].offsetLeft,
        behavior: 'auto',
      })
    }
  }

  const totalPages = Math.ceil(range.total / range.cardsPerPage)
  // The final page can share cards with the preceding page when the scroll reaches its limit.
  const currentPage =
    range.last === range.total ? totalPages : Math.ceil(range.first / range.cardsPerPage)

  const previous = (
    <>
      <IconArrowLeft className={styles.browseIcon} aria-hidden="true" />
      {site('previous')}
    </>
  )
  const next = (
    <>
      {site('next')}
      <IconArrowRight className={styles.browseIcon} aria-hidden="true" />
    </>
  )

  return (
    <div className={styles.browse}>
      <div className={styles.viewport} ref={viewport}>
        <BrowseMediaVisible.Provider value={mediaVisible}>{children}</BrowseMediaVisible.Provider>
      </div>
      {totalPages > 1 && (
        <div className={styles.browseControls} role="group" aria-label={label}>
          <Button
            variant="secondary"
            size="small"
            disabled={range.first === 1}
            aria-label={locations ? site('locations.previousCards') : t('previousCards')}
            onClick={() => {
              step(-1)
            }}
          >
            {/* Overlap both labels so the wider translation sizes each control. */}
            <span>{previous}</span>
            <span aria-hidden="true">{next}</span>
          </Button>
          <span>{t('pagePosition', { current: currentPage, total: totalPages })}</span>
          <Button
            variant="secondary"
            size="small"
            disabled={range.last === range.total}
            aria-label={locations ? site('locations.nextCards') : t('nextCards')}
            onClick={() => {
              step(1)
            }}
          >
            <span>{next}</span>
            <span aria-hidden="true">{previous}</span>
          </Button>
        </div>
      )}
    </div>
  )
}
