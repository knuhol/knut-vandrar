import type { CSSProperties } from 'react'
import { getTranslations } from 'next-intl/server'
import Image from 'next/image'
import { IconArrowUpRight as ArrowUpRight, IconArrowRight } from '@tabler/icons-react'

import { FactTag } from '../FactTag/FactTag'
import { TrailTags } from '../TrailTags/TrailTags'
import { TrailRatings } from '../TrailRatings/TrailRatings'
import { TrailPracticalities } from '../TrailPracticalities/TrailPracticalities'

import { HikeSection } from '../HikeSection/HikeSection'
import styles from './TrailFacts.module.scss'
import { locationDirectory } from '@/api/locations'
import { ButtonLink } from '@/components/Button/Button'
import { locationHref } from '@/locations/routes'
import { Heading } from '@/components/Heading/Heading'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { hasCountryFlag } from '@/components/Flag/assets'
import { PublicFlag } from '@/components/PublicFlag/PublicFlag'

import type { Locale } from '@/i18n/routing'
import { logoSize } from '@/hiking/logoSize'
import { imageUrl } from '@/api/images'
import type { Hike } from '@/api/hikes'
import type { TrailRatings as Ratings } from '@/hiking/presentation'
import type { TrailDetails } from '@/hiking/details'

// Shared geographic facts support either a named trail or a hiking area.
type HikingLocation = NonNullable<Hike['location']>

export async function TrailFacts({
  draft = false,
  location,
  locale,
  ratings,
  details,
}: {
  draft?: boolean
  location: HikingLocation
  locale: Locale
  ratings?: Ratings
  details?: TrailDetails
}) {
  const t = await getTranslations('Site')
  const destination =
    location.published &&
    (await locationDirectory(locale).catch(() => [])).find((item) => item.id === location.id)
  const countries = new Intl.DisplayNames([locale], { type: 'region' })
  const tags = location.tags ?? []

  return (
    <HikeSection
      id="trail"
      title={t(`locationKind.${location.kind}`)}
      heading="prominent"
      introduction={t(location.kind === 'trail' ? 'trailGeneralIntro' : 'areaGeneralIntro')}
      beforeTitle={!location.published && <PublicHikeStatus status="draft" />}
    >
      <div className={styles.summary}>
        <div className={styles.identity} data-has-logo={Boolean(location.logo_url) || undefined}>
          <dl className={styles.facts}>
            <div>
              <dt className="visually-hidden">{t('name')}</dt>
              <dd className={styles.name}>
                <Heading as="h3" tone="brand">
                  {location.official_url ? (
                    <a
                      className="link-dotted"
                      href={location.official_url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {location.name}
                      <ArrowUpRight className={styles.externalIcon} aria-hidden="true" />
                    </a>
                  ) : (
                    location.name
                  )}
                </Heading>
                {destination && (
                  <div className={styles.destination}>
                    <ButtonLink size="small" href={locationHref(destination)}>
                      {t(`locations.more.${location.kind}`)}
                      <IconArrowRight size={18} aria-hidden="true" />
                    </ButtonLink>
                  </div>
                )}
              </dd>
            </div>
            {location.country_codes.length > 0 && (
              <div>
                <dt className="visually-hidden">{t('countries')}</dt>
                <dd>
                  <ul className={styles.countries}>
                    {location.country_codes.map((code) => (
                      <li key={code} className={styles.country}>
                        <FactTag
                          kind="country"
                          adornment={hasCountryFlag(code) && <PublicFlag country={code} />}
                        >
                          {countries.of(code) ?? code}
                        </FactTag>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
          {tags.length > 0 && (
            <div className={styles.tags}>
              <TrailTags tags={tags} />
            </div>
          )}
        </div>
        <LocationLogo location={location} draft={draft} />
      </div>
      <div className={styles.details}>
        {details && <TrailPracticalities details={details} locale={locale} />}
        {ratings && (
          <div className={styles.practicalities}>
            <TrailRatings ratings={ratings} />
          </div>
        )}
      </div>
    </HikeSection>
  )
}

export async function LocationLogo({
  location,
  draft,
}: {
  location: HikingLocation
  draft: boolean
}) {
  if (!location.logo_url) {
    return null
  }
  const size = location.logo_url
    ? await logoSize(location.id, location.image_revision, draft)
    : null
  const logoStyle = size
    ? ({
        '--logo-ratio': size.ratio,
        '--logo-width': size.factor,
      } as CSSProperties)
    : undefined

  return (
    <div className={styles.logoFrame}>
      <Image
        src={imageUrl(location.logo_url, draft)}
        alt=""
        width={320}
        height={160}
        sizes="(min-width: 641px) 33vw, 100vw"
        className={styles.logo}
        style={logoStyle}
        unoptimized
      />
    </div>
  )
}
