import { useFormatter, useTranslations } from 'next-intl'
import { IconArrowRight as ArrowRight } from '@tabler/icons-react'

import { EndpointLocation } from '../EndpointLocation/EndpointLocation'
import styles from './HikeFacts.module.scss'

import { HikeStats } from '@/app/[locale]/components/HikeStats/HikeStats'
import { Heading } from '@/components/Heading/Heading'
import type { Hike } from '@/api/hikes'
import type { HikeEndpoints } from '@/hiking/presentation'

export function HikeFacts({ hike, endpoints }: { hike: Hike; endpoints?: HikeEndpoints }) {
  const t = useTranslations('Site')
  const format = useFormatter()
  const start = hike.actual_start_at ?? hike.planned_start_at
  const end = hike.actual_end_at ?? hike.planned_end_at
  const hasStats =
    hike.duration_days != null ||
    hike.duration_minutes != null ||
    hike.distance_km != null ||
    hike.ascent_m != null

  const dateOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: hike.time_zone ?? undefined,
  } as const
  const startDate = start && format.dateTime(new Date(start), dateOptions)
  const endDate = end && format.dateTime(new Date(end), dateOptions)

  return (
    <div className={styles.facts}>
      <div className="visually-hidden">
        <Heading as="h2" variant="subsection">
          {t('hikeFacts')}
        </Heading>
      </div>
      <div className={styles.content}>
        {(hike.start_point || hike.end_point || endpoints?.start || endpoints?.end) && (
          <dl className={styles.values}>
            {(hike.start_point || endpoints?.start) && (
              <div className={styles.row}>
                <dt>{t('start')}</dt>
                <dd>
                  <EndpointLocation
                    name={hike.start_point}
                    coordinates={endpoints?.start}
                    stage={hike.first_stage_number}
                  />
                </dd>
              </div>
            )}
            {(hike.end_point || endpoints?.end) && (
              <div className={styles.row}>
                <dt>{t(hike.status === 'aborted' ? 'stoppingPoint' : 'finish')}</dt>
                <dd>
                  <EndpointLocation
                    name={hike.end_point}
                    coordinates={endpoints?.end}
                    stage={hike.last_stage_number}
                  />
                </dd>
              </div>
            )}
          </dl>
        )}
        <dl>
          {(hasStats || start) && (
            <div className={styles.endpoints}>
              {hasStats && (
                <>
                  <dt className="visually-hidden">{t('hikeStats')}</dt>
                  <dd>
                    <HikeStats hike={hike} variant="overview" />
                  </dd>
                </>
              )}
              {start && (
                <>
                  <dt className="visually-hidden">{t('dates')}</dt>
                  <dd>
                    <div className={styles.route}>
                      <time dateTime={start}>{startDate}</time>
                      {end && endDate !== startDate && (
                        <>
                          <ArrowRight className={styles.arrow} aria-hidden="true" />
                          <time dateTime={end}>{endDate}</time>
                        </>
                      )}
                    </div>
                  </dd>
                </>
              )}
            </div>
          )}
        </dl>
      </div>
    </div>
  )
}
