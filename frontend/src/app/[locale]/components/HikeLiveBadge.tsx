'use client'

import { useTranslations } from 'next-intl'

import { useHikeActivity } from '@/components/HikeActivity'

export function HikeLiveBadge({
  slug,
  awaitingDeparture,
}: {
  slug: string
  awaitingDeparture?: boolean
}) {
  const t = useTranslations('Site')
  const activity = useHikeActivity()

  const current = activity?.slug === slug ? activity : undefined
  if ((current?.awaitingDeparture ?? awaitingDeparture) && !current?.sending) {
    return <span className="text-sm font-bold">{t('hikeAwaitingDeparture')}</span>
  }
  if (!current?.sending) {
    return null
  }

  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-live-position-soft px-3.25 py-1 font-statistic text-sm font-bold text-ink">
      <span
        className="live-position-pulse relative size-2.5 shrink-0 rounded-full border border-paper bg-live-position"
        aria-hidden="true"
      />
      {t('hikeLiveBadge')}
    </span>
  )
}
