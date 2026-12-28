'use client'

import { useTranslations } from 'next-intl'
import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react'

import { HikeKeyboardNavigation } from '../HikeKeyboardNavigation'
import styles from './HikePagination.module.scss'
import { Link } from '@/i18n/navigation'

type Neighbor = { id?: string; slug: string; title: string }

// Resolve localized links together during SSR. An async server link would stream in a
// separate hidden segment that a scriptless reader cannot insert into this navigation.
export function HikePagination({
  neighbors,
  locations = false,
}: {
  neighbors: { previous?: Neighbor | null; next?: Neighbor | null }
  locations?: boolean
}) {
  const t = useTranslations('Site')
  if (!neighbors.previous && !neighbors.next) {
    return null
  }

  return (
    <nav
      id={locations ? 'adjacent-locations' : 'adjacent-hikes'}
      aria-label={t(locations ? 'locations.title' : 'hikeNavigation')}
      className={styles.pagination}
    >
      <HikeKeyboardNavigation
        locations={locations}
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
            href={{
              pathname: locations ? '/locations/[slug]' : '/hikes/[slug]',
              params: { slug: neighbor.slug },
            }}
            aria-keyshortcuts={next ? 'ArrowRight' : 'ArrowLeft'}
            data-link-kind="directional"
            className={styles.link}
            data-direction={direction}
          >
            <span className={styles.label}>
              <Arrow className={styles.arrow} aria-hidden="true" />
              {locations ? t(`locations.${direction}`) : t(next ? 'nextHike' : 'previousHike')}
            </span>
            <span className={styles.title}>{neighbor.title}</span>
          </Link>
        )
      })}
    </nav>
  )
}
