'use client'

import { useTranslations } from 'next-intl'

import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { useHikeActivity } from '@/components/HikeActivity'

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
    return <span className="text-sm font-bold">{t('hikeAwaitingDeparture')}</span>
  }
  if (!current?.sending) {
    return null
  }

  return <PublicHikeStatus status="live" appearance={appearance} />
}
