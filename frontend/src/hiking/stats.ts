import type { useTranslations } from 'next-intl'

import type { HikeSummary } from '@/api/hikes'

export function hasCompleteHikeStats(
  hike: Pick<HikeSummary, 'duration_days' | 'distance_km' | 'ascent_m'>,
) {
  return hike.duration_days != null && hike.distance_km != null && hike.ascent_m != null
}

export function formatElapsedHikeTime(
  t: ReturnType<typeof useTranslations<'Site.map'>>,
  minutes: number,
) {
  const hours = Math.floor(minutes / 60)
  if (hours < 1) {
    return t('elapsedHikeMinutes', { minutes })
  }
  if (hours < 24) {
    return t('elapsedHikeHoursAndMinutes', { hours, minutes: minutes % 60 })
  }
  return t('elapsedHikeTime', { days: Math.floor(hours / 24), hours: hours % 24 })
}
