'use client'

import { useTranslations } from 'next-intl'

import styles from './HikeLiveBadge.module.scss'

import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { useHikeActivity } from '@/components/HikeActivity'
import { BadgeLabel } from '@/components/BadgeLabel/BadgeLabel'

export function HikeLiveBadge({
  slug,
  awaitingDeparture,
  appearance,
  showDeparture = true,
}: {
  slug: string
  awaitingDeparture?: boolean
  appearance?: 'standard' | 'inverted'
  showDeparture?: boolean
}) {
  const t = useTranslations('Site')
  const activity = useHikeActivity()

  const current = activity?.slug === slug ? activity : undefined
  if (showDeparture && (current?.awaitingDeparture ?? awaitingDeparture) && !current?.sending) {
    return (
      <span className={styles.departure}>
        <BadgeLabel>{t('hikeAwaitingDeparture')}</BadgeLabel>
      </span>
    )
  }
  if (!current?.sending) {
    return null
  }

  return <PublicHikeStatus status="live" appearance={appearance} />
}
