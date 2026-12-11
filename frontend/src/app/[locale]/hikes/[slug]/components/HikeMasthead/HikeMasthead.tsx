import { useTranslations } from 'next-intl'

import styles from './HikeMasthead.module.css'
import { HikeCoverPicture } from './HikeCoverPicture'

import { Heading } from '@/components/Heading/Heading'
import { Container } from '@/components/Container/Container'
import { HikeLiveBadge } from '@/app/[locale]/components/HikeLiveBadge'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { HikeStats } from '@/app/[locale]/components/HikeStats'
import { hasCompleteHikeStats } from '@/hiking/stats'
import { hikeCoverSources } from '@/api/images'
import type { Hike } from '@/api/hikes'
import { Link } from '@/i18n/navigation'

export function HikeMasthead({ hike }: { hike: Hike }) {
  const t = useTranslations('Site')
  const hasCompleteStats = hasCompleteHikeStats(hike)
  const covers = hikeCoverSources(hike)

  return (
    <header
      className={`${styles.landscape} relative isolate flex items-end overflow-hidden bg-forest text-cream`}
      data-header-backdrop={covers ? '' : undefined}
    >
      {covers && (
        <HikeCoverPicture key={covers.mobile} covers={covers} title={hike.translation.title} />
      )}
      <div className={`${styles.shade} pointer-events-none absolute inset-0 -z-10`} />
      <div className="absolute inset-x-0 top-0 z-10 py-5 tablet:py-7">
        <Container>
          <nav
            aria-label={t('breadcrumbs')}
            className="links-on-dark inline-flex max-w-full text-sm text-cream"
          >
            <ol className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <li>
                <Link
                  href="/hikes"
                  className="text-cream no-underline decoration-2 hover:underline focus-visible:underline"
                >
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
        <div className="content-enter pt-32 pb-12 tablet:pt-40 tablet:pb-16">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <span className={`${styles.status} flex-wrap items-center gap-2`}>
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
          {hike.translation.tagline && (
            <p className="page-lead text-cream">{hike.translation.tagline}</p>
          )}
          {hasCompleteStats && (
            <div className="mt-8">
              <HikeStats hike={hike} variant="cover" />
            </div>
          )}
        </div>
      </Container>
    </header>
  )
}
