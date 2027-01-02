import { Suspense } from 'react'
import NextLink from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { IconArrowRight, IconRoute, IconMap, IconFootsteps } from '@tabler/icons-react'
import { FeaturedFilm } from '../FeaturedFilm/FeaturedFilm'
import type { selectHighlights } from '../../homeContent'
import { typography } from '../../typography'
import { plannedOutline } from './plannedOutline'
import { HighlightCover } from './HighlightCover'
import styles from './Highlights.module.scss'
import { Heading } from '@/components/Heading/Heading'
import { LocationPhoto } from '@/components/LocationCard/LocationCard'
import { collectionDates } from '@/hiking/collection'
import type { CardData } from '@/locations/presentation'
import type { Film } from '@/config/featuredFilm'
import { hikeCoverSources, fallbackCoverFor } from '@/api/images'
import type { Locale } from '@/i18n/routing'
import { hikePath, hikesPath, locationsPath, locationPath } from '@/seo/urls'

type Props = {
  locale: Locale
  selection: ReturnType<typeof selectHighlights>
  film: Film | null
  pick?: CardData
  season?: 'winter' | 'spring' | 'summer' | 'autumn'
  ongoing: boolean
}

async function PlannedRoute({ id, locale }: { id: string; locale: Locale }) {
  const path = await plannedOutline(id, locale)

  return path ? (
    <svg viewBox="0 0 100 80">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <IconRoute />
  )
}

export function Highlights({ locale, selection, film, pick, season, ongoing }: Props) {
  const t = useTranslations('Site.homepage')
  const site = useTranslations('Site')
  const format = useFormatter()
  const display = (text: string) => typography(locale, text)
  const { plan, latest } = selection
  const pair = ongoing ? (['hikes', 'locations'] as const) : selection.pair

  return (
    <div className={styles.highlights} data-highlights="">
      {pair.map((kind, index) => {
        if (kind === 'film' && film) {
          return (
            <FeaturedFilm
              key={kind}
              film={{
                title: film.title,
                videoId: film.videoId,
                durationMinutes: film.durationMinutes,
                trailer: film.trailer,
                thumbnail: film.thumbnail,
              }}
            />
          )
        }
        const action = 'hero_' + kind + '_' + String(index + 1)
        if (kind === 'hikes' || kind === 'locations') {
          const hikes = kind === 'hikes'
          const Icon = hikes ? IconFootsteps : IconMap
          const href = hikes ? hikesPath(locale) : locationsPath(locale)
          const anchor = hikes ? '#stories' : '#plan'
          // Let PageMotion move keyboard focus for same-page links.
          const HighlightLink = ongoing ? 'a' : NextLink

          return (
            <HighlightLink
              key={kind}
              data-home-action={ongoing ? 'hero_to_' + anchor.slice(1) : action}
              data-link-kind="highlight"
              href={ongoing ? anchor : href}
              className={styles.highlight}
              prefetch={ongoing ? undefined : false}
            >
              <Icon aria-hidden className={styles.symbol} />
              <div>
                <Heading as="h2" variant="subsection">
                  <span className={styles.action}>
                    {display(t(hikes ? 'storiesLink' : 'guideLink'))}
                    <IconArrowRight size={18} aria-hidden />
                  </span>
                </Heading>
                <p>{display(t(hikes ? 'storiesBlurb' : 'planBlurb'))}</p>
              </div>
            </HighlightLink>
          )
        }
        if (kind === 'pick' && pick) {
          const { location } = pick
          return (
            <NextLink
              key={kind}
              data-home-action={action}
              data-link-kind="highlight"
              className={styles.highlight}
              prefetch={false}
              href={locationPath(locale, location)}
            >
              <div className={styles.media} data-home-image="">
                <LocationPhoto item={pick} loading="eager" />
              </div>
              <div>
                <small>
                  {season ? t(`pickSeasons.${season}`) : t('pickTag')} /{' '}
                  {site(`locationKind.${location.kind}`)}
                </small>
                <Heading as="h2" variant="subsection">
                  {location.name}
                </Heading>
                <span className={styles.action}>
                  {t(location.kind === 'area' ? 'areaLink' : 'trailLink')}
                  <IconArrowRight size={17} aria-hidden />
                </span>
              </div>
            </NextLink>
          )
        }
        const planned = kind === 'plan'
        const hike = planned ? plan : latest
        if (!hike) {
          return null
        }
        const { seasons, year } = collectionDates(hike)
        const cover = hikeCoverSources(hike) ?? fallbackCoverFor(hike.location_is_mountain)
        const title =
          hike.hiking_locality?.trim() ||
          hike.location_name?.trim() ||
          hike.geographic_label?.trim() ||
          hike.title
        const date = [seasons[0] && site(`seasons.${seasons[0]}`), year].filter(Boolean).join(' ')

        return (
          <NextLink
            key={kind}
            data-home-action={action}
            data-link-kind="highlight"
            className={styles.highlight}
            prefetch={false}
            href={hikePath(locale, hike.slug)}
          >
            {planned ? (
              <span className={styles.route} aria-hidden="true" data-home-outline="">
                <Suspense
                  fallback={
                    <noscript>
                      <IconRoute />
                    </noscript>
                  }
                >
                  <PlannedRoute id={hike.id} locale={locale} />
                </Suspense>
              </span>
            ) : (
              <div className={styles.media} data-home-image="">
                <HighlightCover
                  src={cover.card}
                  fallback={fallbackCoverFor(hike.location_is_mountain).card}
                />
              </div>
            )}
            <div>
              <small>
                {display(t(planned ? 'nextTag' : 'latestTag'))}
                {date && ' / ' + date}
              </small>
              <Heading as="h2" variant="subsection">
                {display(title)}
              </Heading>
              <div className={styles.details}>
                {hike.distance_km != null && (
                  <span>
                    {site('distance', {
                      value: format.number(hike.distance_km, { maximumFractionDigits: 0 }),
                    })}
                  </span>
                )}
                <span className={styles.action}>
                  {planned ? (
                    t('planLink')
                  ) : (
                    <>
                      <span className={styles.full}>{t('storyLink')}</span>
                      <span className={styles.mobile}>{t('storyLinkMobile')}</span>
                    </>
                  )}
                  <IconArrowRight size={17} aria-hidden />
                </span>
              </div>
            </div>
          </NextLink>
        )
      })}
    </div>
  )
}
