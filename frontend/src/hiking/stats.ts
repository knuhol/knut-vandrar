import type { englishHikingStatistics } from './statisticsMessages'
import type { HikeSummary } from '@/api/hikes'
import type { TrackingProgress } from '@/api/tracking'

type StatisticsMessage = keyof typeof englishHikingStatistics
type StatisticsText = (key: StatisticsMessage, values: Record<string, string | number>) => string
type NumberText = (
  value: number,
  options: Pick<Intl.NumberFormatOptions, 'minimumFractionDigits' | 'maximumFractionDigits'>,
) => string

type ProgressData = Pick<
  TrackingProgress,
  | 'first_recorded_at'
  | 'latest_recorded_at'
  | 'average_metres_per_day'
  | 'walking_metres_per_hour'
  | 'current_walking_metres_per_hour'
  | 'tracking_interval_minutes'
  | 'completed'
  | 'remaining'
>

export function hasCompleteHikeStats(
  hike: Pick<HikeSummary, 'duration_days' | 'distance_km' | 'ascent_m'>,
) {
  return hike.duration_days != null && hike.distance_km != null && hike.ascent_m != null
}

export function formatElapsedHikeTime(
  t: (
    key: Extract<StatisticsMessage, `elapsedHike${string}`>,
    values: Record<string, number>,
  ) => string,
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

export function hikeProgressStatistics(
  progress: ProgressData | null | undefined,
  now: number | undefined,
  finished: boolean,
  t: StatisticsText,
  number: NumberText,
) {
  const firstFix = progress?.first_recorded_at
  const elapsed =
    firstFix && now !== undefined ? Math.max(0, now - Date.parse(firstFix)) : undefined
  const elapsedHours = elapsed === undefined ? undefined : elapsed / 3_600_000
  const average = progress?.average_metres_per_day
  const speed = progress?.current_walking_metres_per_hour
  const walkingSpeed =
    progress?.latest_recorded_at &&
    now !== undefined &&
    speed != null &&
    progress.tracking_interval_minutes != null
      ? t('currentWalkingSpeed', {
          speed: number(speed / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
        })
      : undefined
  const metresPerHour =
    average != null && elapsedHours !== undefined && elapsedHours > 0
      ? (progress?.completed ?? 0) / elapsedHours
      : undefined

  let estimate: { value: string; unit: 'walking' | 'days' } | undefined
  if (progress && metresPerHour !== undefined && metresPerHour > 0 && !finished) {
    const daysLeft = progress.remaining / metresPerHour / 24
    const pace = progress.walking_metres_per_hour
    if (daysLeft < 1 && pace != null && pace > 0) {
      const walkingMinutes = (progress.remaining / pace) * 60
      const minutesWithPauses = walkingMinutes * 1.25
      const roundedMinutes = Math.max(15, Math.round(minutesWithPauses / 15) * 15)
      const hours = Math.floor(roundedMinutes / 60)
      const minutes = roundedMinutes % 60

      let value
      if (hours > 0 && minutes > 0) {
        value = t('estimatedHikeHoursAndMinutes', { hours, minutes })
      } else if (hours > 0) {
        value = t('estimatedHikeHours', { hours })
      } else {
        value = t('estimatedHikeMinutes', { minutes })
      }

      estimate = { value, unit: 'walking' }
    } else {
      estimate = {
        value: t('estimatedHikeDays', { days: Math.max(1, Math.round(daysLeft)) }),
        unit: 'days',
      }
    }
  }

  return {
    averageProgress:
      average == null
        ? undefined
        : t('averageHikeProgress', {
            kilometers: number(average / 1000, { maximumFractionDigits: 0 }),
          }),
    walkingSpeed,
    elapsedTime:
      elapsed === undefined ? undefined : formatElapsedHikeTime(t, Math.floor(elapsed / 60_000)),
    estimate,
  }
}
