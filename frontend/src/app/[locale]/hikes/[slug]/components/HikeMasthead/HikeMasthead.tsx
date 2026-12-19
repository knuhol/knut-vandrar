import { useTranslations } from 'next-intl'
import { IconMapPin } from '@tabler/icons-react'

import styles from './HikeMasthead.module.scss'
import { HikeCoverPicture } from './HikeCoverPicture'

import { Heading } from '@/components/Heading/Heading'
import { Container } from '@/components/Container/Container'
import { HikeLiveBadge } from '@/app/[locale]/components/HikeLiveBadge/HikeLiveBadge'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { HikeStats } from '@/app/[locale]/components/HikeStats/HikeStats'
import { hasCompleteHikeStats } from '@/hiking/stats'
import { hikeCoverSources } from '@/api/images'
import type { Hike } from '@/api/hikes'
import { Link } from '@/i18n/navigation'

export function HikeMasthead({ hike }: { hike: Hike }) {
  const t = useTranslations('Site')
  const hasCompleteStats = hasCompleteHikeStats(hike)
  const covers = hikeCoverSources(hike)

  return (
    <header className={styles.landscape} data-header-backdrop={covers ? '' : undefined}>
      {covers && (
        <HikeCoverPicture key={covers.mobile} covers={covers} title={hike.translation.title} />
      )}
      <div className={styles.shade} />
      <div className={styles.breadcrumbBar}>
        <Container>
          <nav aria-label={t('breadcrumbs')} className={styles.breadcrumb}>
            <ol className={styles.breadcrumbItems}>
              <li>
                <Link href="/hikes" className={styles.breadcrumbLink}>
                  {t('hikes')}
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">{hike.translation.title}</li>
            </ol>
          </nav>
        </Container>
      </div>
      <Container>
        <div className={`${styles.content} content-enter`}>
          <div className={styles.badges}>
            <span className={styles.status}>
              {hike.published === false && (
                <PublicHikeStatus appearance="inverted" status="draft" />
              )}
              <PublicHikeStatus appearance="inverted" status={hike.status} />
              {hike.status === 'ongoing' && (
                <HikeLiveBadge
                  appearance="inverted"
                  slug={hike.translation.slug}
                  awaitingDeparture={hike.awaiting_departure}
                />
              )}
            </span>
          </div>
          <Heading tone="inverse" eyebrow={hike.translation.geographic_label}>
            {hike.translation.title || t('untitledHike')}
          </Heading>
          {hike.location?.name && (
            <p className={styles.hikeLocation}>
              <IconMapPin aria-hidden="true" />
              <span>{hike.location.name}</span>
            </p>
          )}
          {hike.translation.tagline && <p className={styles.lead}>{hike.translation.tagline}</p>}
          {hasCompleteStats && (
            <div className={styles.stats}>
              <HikeStats hike={hike} variant="cover" />
            </div>
          )}
        </div>
      </Container>
    </header>
  )
}
