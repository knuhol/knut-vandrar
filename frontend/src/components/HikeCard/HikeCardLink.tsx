'use client'

import type { ReactNode } from 'react'

import { HikeSelectionLabel } from './HikeSelectionLabel'
import { useHikeSelection } from './HikeSelection'
import styles from './HikeCard.module.scss'

import type { CollectionHike } from '@/api/hikes'
import type { CoverSources } from '@/api/images'
import { Link } from '@/i18n/navigation'
import { prefetchHikeCover } from '@/hiking/prefetchCovers'

export function HikeCardLink({
  id,
  slug,
  category,
  covers,
  titleId,
  locationId,
  children,
}: Pick<CollectionHike, 'id' | 'slug' | 'category'> & {
  covers: CoverSources | null
  titleId: string
  locationId?: string
  children: ReactNode
}) {
  const selection = useHikeSelection()
  const selected = selection.id === id
  const descriptionIds = [locationId, selected && `${titleId}-selection`].filter(Boolean).join(' ')

  function prefetchCover() {
    if (covers) {
      void prefetchHikeCover(covers, 'high')
    }
  }

  return (
    <Link
      className={styles.card}
      href={{ pathname: '/hikes/[slug]', params: { slug } }}
      data-link-kind="card"
      data-hike-category={category ?? 'unknown'}
      data-map-selectable={selection.enabled || undefined}
      data-map-selected={selected || undefined}
      aria-labelledby={titleId}
      aria-describedby={descriptionIds || undefined}
      onFocus={prefetchCover}
      onPointerEnter={prefetchCover}
    >
      {selection.enabled && <HikeSelectionLabel id={`${titleId}-selection`} hidden={!selected} />}
      {children}
    </Link>
  )
}
