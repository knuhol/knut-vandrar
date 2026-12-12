'use client'

import { useTranslations } from 'next-intl'
import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react'

import { HikeKeyboardNavigation } from '../HikeKeyboardNavigation'
import styles from './HikePagination.module.scss'

import type { HikeNeighbors } from '@/api/hikes'
import { Link } from '@/i18n/navigation'

// Resolve localized links together during SSR. An async server link would stream in a
// separate hidden segment that a scriptless reader cannot insert into this navigation.
export function HikePagination({ neighbors }: { neighbors: HikeNeighbors }) {
  const t = useTranslations('Site')
  if (!neighbors.previous && !neighbors.next) {
    return null
  }

  return (
    <nav id="adjacent-hikes" aria-label={t('hikeNavigation')} className={styles.pagination}>
      <HikeKeyboardNavigation
        previousSlug={neighbors.previous?.slug}
        nextSlug={neighbors.next?.slug}
      />
      {(['previous', 'next'] as const).map((direction) => {
        const neighbor = neighbors[direction]
        if (!neighbor) {
          return null
        }
        const next = direction === 'next'
        const Arrow = next ? IconArrowRight : IconArrowLeft

        return (
          <Link
            key={direction}
            href={{ pathname: '/hikes/[slug]', params: { slug: neighbor.slug } }}
            aria-keyshortcuts={next ? 'ArrowRight' : 'ArrowLeft'}
            data-link-kind="directional"
            className={styles.link}
            data-direction={direction}
          >
            <span className={styles.label}>
              <Arrow className={styles.arrow} aria-hidden="true" />
              {t(next ? 'nextHike' : 'previousHike')}
            </span>
            <span className={styles.title}>{neighbor.title}</span>
          </Link>
        )
      })}
    </nav>
  )
}
