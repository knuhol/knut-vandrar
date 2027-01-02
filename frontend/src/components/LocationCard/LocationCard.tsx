'use client'

import { useState, useId, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Seasons } from './Seasons'
import styles from './LocationCard.module.scss'
import { locationCover, markings, nights, type CardData } from '@/locations/presentation'
import { locationHref } from '@/locations/routes'
import { fallbackCoverFor } from '@/api/images'
import { waterIcons } from '@/icons/hiking'
import { accommodationAppearance } from '@/icons/accommodation'
import { accommodationType, waterSources } from '@/hiking/presentation'
import { Flag } from '@/components/Flag/Flag'
import { BadgeLabel } from '@/components/BadgeLabel/BadgeLabel'

import { Heading } from '@/components/Heading/Heading'
import { HikeSelectionLabel } from '@/components/HikeCard/HikeSelectionLabel'
import hikeCard from '@/components/HikeCard/HikeCard.module.scss'
import { ButtonLink } from '@/components/Button/Button'
import { PublicBadge, PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { HikeCoverPicture } from '@/app/[locale]/hikes/[slug]/components/HikeMasthead/HikeCoverPicture'
import masthead from '@/app/[locale]/hikes/[slug]/components/HikeMasthead/HikeMasthead.module.scss'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { StarRating } from '@/components/StarRating/StarRating'
import { Link } from '@/i18n/navigation'

export type LocationCardBody = 'practical' | 'ratings'

const SCORES = [
  ['facilities', 'facilities'],
  ['maintenance', 'maintenance'],
  ['resupplies', 'resupplies'],
  ['public_transport', 'publicTransport'],
  ['difficulty', 'difficulty'],
] as const

export function LocationPhoto({
  item,
  hero = false,
  loading = hero ? 'eager' : 'lazy',
}: {
  item: CardData
  hero?: boolean
  loading?: 'eager' | 'lazy'
}) {
  const t = useTranslations('Site.locations')
  const [failed, setFailed] = useState(false)
  const mountain = item.terrain === 'mountain'
  if (hero && (!item.cover_id || failed)) {
    return <HikeCoverPicture covers={null} mountainLocation={mountain} title="" />
  }
  const variant = hero ? 'desktop' : 'card'
  const fallback = fallbackCoverFor(mountain).card
  const source = failed ? fallback : locationCover(item, variant)
  const picture = (
    <picture>
      {hero && <source media="(max-width: 640px)" srcSet={locationCover(item, 'mobile')} />}
      <RevealImage
        key={source}
        src={source}
        alt={hero ? item.location.name || t('untitled') : ''}
        fill
        unoptimized
        fit="cover"
        loading={loading}
        fetchPriority={hero ? 'high' : 'auto'}
        onError={(event) => {
          if (source === fallback) {
            event.currentTarget.hidden = true
          } else {
            setFailed(true)
          }
        }}
      />
    </picture>
  )

  return hero ? (
    <>
      <div className={masthead.cover}>{picture}</div>
      <div className={masthead.shade} />
    </>
  ) : (
    picture
  )
}

export function LocationSymbol({ trail }: { trail: boolean }) {
  return trail ? (
    <span aria-hidden="true" className={styles.blaze} />
  ) : (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.3 7.5l4.8-4 5.3 2.1 4.6-.8 2.7 4.8-2.2 4.1 .9 4.4-5.8 2.1-3.4-2.2-5.9 .9-.5-5.2-1.7-2.3z" />
    </svg>
  )
}

export function WaymarkingBadge({
  value,
  kind,
}: {
  value: CardData['waymarking']
  kind: CardData['location']['kind']
}) {
  const t = useTranslations('Site.locations.waymarking')
  if (!value) {
    return null
  }
  const Way = markings[value]

  return (
    <PublicBadge
      appearance="location"
      icon={
        <Way
          aria-hidden="true"
          color={value === 'unmarked' ? 'currentColor' : 'var(--color-orange)'}
        />
      }
    >
      {t(value, { kind })}
    </PublicBadge>
  )
}

function Badges({ item }: { item: CardData }) {
  const { location, waymarking } = item
  const t = useTranslations('Site')

  return (
    <div
      className={styles.badges}
      data-long={(location.kind === 'area' && waymarking === 'partly_waymarked') || undefined}
    >
      <PublicBadge
        appearance="location"
        icon={<LocationSymbol trail={location.kind === 'trail'} />}
      >
        {t(`locationKind.${location.kind}`)}
      </PublicBadge>
      {!location.published && <PublicHikeStatus status="draft" appearance="inverted" />}
      <WaymarkingBadge kind={location.kind} value={waymarking} />
    </div>
  )
}
function PracticalBody({ location }: { location: CardData['location'] }) {
  const t = useTranslations('Site')
  return (
    <div className={styles.body}>
      {(['water', 'overnight'] as const).map((kind) => {
        const drinking = kind === 'water'
        const status = drinking ? location.water_sources_status : location.overnight_options_status
        const available: readonly string[] = drinking
          ? location.water_sources
          : location.overnight_options

        const missing = status === 'unknown' || available.length === 0

        return (
          <div key={kind}>
            <strong>{t(`locations.${kind}`)}</strong>
            <div className={styles.options} data-kind={kind}>
              {missing
                ? t(status === 'unknown' ? 'locations.unknown' : 'locations.none')
                : (drinking ? waterSources : nights).map((option) => {
                    const type = accommodationAppearance(accommodationType(option))
                    const isWater = option === 'tap' || option === 'natural' || option === 'shop'
                    const Icon = isWater ? waterIcons[option] : type.Icon
                    const label = isWater
                      ? t(`practicalities.waterSources.${option}`)
                      : t(`accommodation.${type.label}`)
                    const active = available.includes(option)
                    const name = `${label}: ${t(active ? 'locations.available' : 'locations.unavailable')}`

                    return (
                      <span key={option} title={name} data-active={active || undefined}>
                        <Icon aria-hidden="true" size={drinking ? '75%' : '70%'} stroke={1.5} />
                        <span className="visually-hidden">{name}</span>
                      </span>
                    )
                  })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function RatingsBody({ location }: { location: CardData['location'] }) {
  const t = useTranslations('Site')

  return (
    <dl className={styles.ratings}>
      {SCORES.map(([key, label]) => {
        const score = location.ratings?.[key]
        const difficulty = key === 'difficulty'

        return (
          <div key={key} className={styles.rating} data-difficulty={difficulty || undefined}>
            <dt>
              {key === 'resupplies'
                ? t('locations.cardResupplies')
                : t(`trailRatings.${label}.label`)}
            </dt>
            <dd>
              {score == null && t('locations.unrated')}
              {score === -1 && (
                <>
                  <span aria-hidden="true">{t('locations.cardNotApplicable')}</span>
                  <span className="visually-hidden">{t('starRating.notApplicable')}</span>
                </>
              )}
              {score != null && score >= 0 && (
                <StarRating value={score / 2} tone={difficulty ? 'caution' : 'default'} compact />
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

function CardBodySlot({
  location,
  body,
}: {
  location: CardData['location']
  body: LocationCardBody
}) {
  return (
    <div className={styles.bodySlot} data-location-body={body}>
      <div className={styles.face} aria-hidden={body !== 'practical'}>
        <PracticalBody location={location} />
      </div>
      <div className={styles.face} aria-hidden={body !== 'ratings'}>
        <RatingsBody location={location} />
      </div>
    </div>
  )
}

function Footer({ item }: { item: CardData }) {
  const t = useTranslations('Site.locations')
  const names = new Intl.DisplayNames(useLocale(), { type: 'region' })

  return (
    <div className={styles.footer}>
      <span className={`${hikeCard.identity} ${styles.region}`}>
        <span className={styles.flags}>
          {item.location.country_codes.map((code) =>
            item.flags.includes(code) ? (
              <span className={styles.flag} key={code}>
                <Flag country={code} label={names.of(code)} />
              </span>
            ) : (
              <span key={code}>{code}</span>
            ),
          )}
        </span>
        <BadgeLabel>{item.terrain ? t(`terrain.${item.terrain}`) : t('unsetTerrain')}</BadgeLabel>
      </span>
      <Seasons months={item.location.hiking_months} />
    </div>
  )
}

export function LocationCard({
  item,
  exclusion,
  excluded = false,
  selected,
  preview = false,
  body,
}: {
  item: CardData
  selected?: boolean
  exclusion?: ReactNode
  excluded?: boolean
  preview?: boolean
  body?: LocationCardBody
}) {
  const t = useTranslations('Site.locations')
  const { location, terrain } = item
  const href = locationHref(location)
  const titleId = useId()
  const card = (
    <div
      className={styles.card}
      data-terrain={terrain}
      data-preview={preview || undefined}
      data-excluded={excluded || undefined}
    >
      <div className={styles.cover}>
        <LocationPhoto item={item} />
        <Badges item={item} />
        {exclusion && (
          <div className={styles.reason} aria-hidden={!excluded} id={`${titleId}-reason`}>
            {exclusion}
          </div>
        )}
        {!preview && (
          <div className={styles.name}>
            <Heading as="h3" id={titleId} tone="inverse">
              {location.name || t('untitled')}
            </Heading>
          </div>
        )}
      </div>
      {preview ? (
        <div className={styles.previewCopy}>
          <Heading as="h2" variant="subsection" tone="inverse">
            {location.name || t('untitled')}
          </Heading>
          <ButtonLink size="small" href={href}>
            {t(`view.${location.kind}`)}
          </ButtonLink>
        </div>
      ) : body ? (
        <CardBodySlot location={location} body={body} />
      ) : (
        <PracticalBody location={location} />
      )}
      <Footer item={item} />
    </div>
  )

  if (preview) {
    return card
  }
  const description = selected ? `${titleId}-selection` : undefined

  return (
    <Link
      href={href}
      data-location-id={location.id}
      data-link-kind="card"
      data-map-selectable={selected !== undefined || undefined}
      data-map-selected={(!excluded && selected) || undefined}
      aria-disabled={excluded || undefined}
      tabIndex={excluded ? -1 : undefined}
      onClick={(event) => {
        if (excluded) {
          event.preventDefault()
        }
      }}
      aria-labelledby={titleId}
      aria-describedby={excluded ? `${titleId}-reason` : description}
      prefetch={false}
      className={
        excluded
          ? `${hikeCard.selectionFrame} ${styles.disabled}`
          : `${hikeCard.card} ${styles.link}`
      }
    >
      {!excluded && selected && <HikeSelectionLabel id={`${titleId}-selection`} />}
      {card}
    </Link>
  )
}
