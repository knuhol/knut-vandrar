import Image from 'next/image'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { IconLeaf, IconMapPin, IconSnowflake, IconSeedling, IconSun } from '@tabler/icons-react'

import { HikeCardLink } from './HikeCardLink'
import { HikeBrowsePhoto } from './HikeBrowsePhoto'
import { HikeLocator } from './HikeLocator/HikeLocator'
import styles from './HikeCard.module.scss'

import type { CollectionHike } from '@/api/hikes'
import { coverSourceSet, hikeCoverSources } from '@/api/images'
import { ButtonLink } from '@/components/Button/Button'
import { Flag } from '@/components/Flag/Flag'
import { Heading } from '@/components/Heading/Heading'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { HikeLiveBadge } from '@/app/[locale]/components/HikeLiveBadge/HikeLiveBadge'
import { responsiveMedia } from '@/config/breakpoints'
import { collectionDates } from '@/hiking/collection'
import { BadgeLabel } from '@/components/BadgeLabel/BadgeLabel'

const seasonIcons = {
  winter: IconSnowflake,
  spring: IconSeedling,
  summer: IconSun,
  autumn: IconLeaf,
}

function HikeCover({ hike }: { hike: CollectionHike }) {
  const cover = hikeCoverSources(hike)
  const sources = cover && coverSourceSet(cover, [cover.thumbnail, cover.card])

  return (
    <div className={styles.media}>
      {cover ? (
        <HikeBrowsePhoto>
          <picture>
            {sources && (
              <source
                srcSet={sources}
                sizes={`auto, ${responsiveMedia.desktop} 33vw, ${responsiveMedia.tablet} 50vw, 100vw`}
              />
            )}
            <Image src={cover.card} alt="" fill className={styles.photo} unoptimized />
          </picture>
        </HikeBrowsePhoto>
      ) : (
        <HikeLocator hike={hike} />
      )}
      <div className={styles.badges}>
        <PublicHikeStatus status={hike.published ? hike.status : 'draft'} appearance="inverted" />
        {hike.published && hike.status === 'ongoing' && (
          <HikeLiveBadge slug={hike.slug} appearance="inverted" showDeparture={false} />
        )}
      </div>
    </div>
  )
}

function HikeCardFooter({ hike }: { hike: CollectionHike }) {
  const t = useTranslations('Site')
  const collection = useTranslations('Site.hikeCollection')
  const format = useFormatter()
  const locale = useLocale()
  const names = new Intl.DisplayNames(locale, { type: 'region' })
  const { seasons, year } = collectionDates(hike)
  const countries = hike.country_codes
  const displayedCountries = countries.length > 2 ? countries.slice(0, 1) : countries
  const elapsed = hike.duration_minutes

  let duration
  if (elapsed == null) {
    duration = undefined
  } else if (elapsed >= 1440 && hike.category !== 'day') {
    duration = t('days', { count: Math.ceil(elapsed / 1440) })
  } else {
    duration = collection('compactDuration', {
      hours: Math.floor(elapsed / 60),
      minutes: elapsed % 60,
    })
  }

  const distance =
    hike.distance_km == null
      ? undefined
      : t('distance', { value: format.number(hike.distance_km, { maximumFractionDigits: 0 }) })

  return (
    <div className={styles.footerContent}>
      <div className={styles.identity}>
        <div
          className={styles.flags}
          aria-label={countries.map((code) => names.of(code)).join(', ') || undefined}
          role={countries.length > 0 ? 'group' : undefined}
        >
          {displayedCountries.map((code) => (
            <Flag key={code} country={code} />
          ))}
          {countries.length > 2 && (
            <BadgeLabel ariaHidden>
              {collection('more', { count: countries.length - 1 })}
            </BadgeLabel>
          )}
        </div>
        {hike.category && <BadgeLabel>{collection(`category.${hike.category}`)}</BadgeLabel>}
      </div>
      {(duration || distance || seasons.length > 0 || year != null) && (
        <div className={styles.details}>
          {(duration || distance) && (
            <div className={styles.metrics}>
              {duration && <span className={styles.duration}>{duration}</span>}
              {distance && <span>{distance}</span>}
            </div>
          )}
          {(seasons.length > 0 || year != null) && (
            <div className={styles.dates}>
              {seasons.length > 0 && (
                <span
                  className={styles.seasons}
                  role="img"
                  aria-label={seasons.map((season) => t(`seasons.${season}`)).join(', ')}
                >
                  {seasons.length <= 2 ? (
                    seasons.map((season) => {
                      const Icon = seasonIcons[season]
                      return <Icon key={season} className={styles.seasonIcon} aria-hidden="true" />
                    })
                  ) : (
                    <span aria-hidden="true">
                      {collection('seasonCount', { count: seasons.length })}
                    </span>
                  )}
                </span>
              )}
              {year != null && <span>{year}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function HikeCard({ hike, group }: { hike: CollectionHike; group: string }) {
  const t = useTranslations('Site')
  const titleId = `${group}-card-${hike.id}`
  const cover = hikeCoverSources(hike)
  const place = hike.hiking_locality?.trim() || hike.location_name?.trim()
  const locationId = place ? `${titleId}-location` : undefined

  return (
    <HikeCardLink
      id={hike.id}
      slug={hike.slug}
      category={hike.category}
      covers={cover}
      titleId={titleId}
      locationId={locationId}
    >
      <HikeCover hike={hike} />
      <div className={styles.cardTitle}>
        <div className={styles.title}>
          <Heading as="h3" id={titleId} tone="inverse">
            {hike.title || t('untitledHike')}
          </Heading>
          {place && (
            <p id={locationId} className={styles.titleLocation}>
              <IconMapPin size={16} aria-hidden="true" />
              <span>{place}</span>
            </p>
          )}
        </div>
      </div>
      <div className={styles.footer}>
        <HikeCardFooter hike={hike} />
      </div>
    </HikeCardLink>
  )
}

export function HikeMapPreview({ hike }: { hike: CollectionHike }) {
  const t = useTranslations('Site')

  return (
    <article
      className={styles.preview}
      data-hike-category={hike.category ?? 'unknown'}
      data-cover={hikeCoverSources(hike) ? 'photo' : 'locator'}
    >
      <HikeCover hike={hike} />
      <div className={styles.title}>
        <Heading as="h2" variant="subsection" tone="inverse">
          {hike.title || t('untitledHike')}
        </Heading>
        <div className={styles.previewAction}>
          <ButtonLink
            size="small"
            href={{ pathname: '/hikes/[slug]', params: { slug: hike.slug } }}
          >
            {t('read')}
          </ButtonLink>
        </div>
      </div>
      <div className={styles.footer}>
        <HikeCardFooter hike={hike} />
      </div>
    </article>
  )
}

export function HikeCardGrid({ hikes, id }: { hikes: CollectionHike[]; id: string }) {
  return (
    <div className={styles.grid}>
      {hikes.map((hike) => (
        <HikeCard key={hike.id} hike={hike} group={id} />
      ))}
    </div>
  )
}
