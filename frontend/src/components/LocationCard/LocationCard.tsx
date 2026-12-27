'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { IconPolygon, IconRoute, IconArrowRight } from '@tabler/icons-react'
import { Seasons } from './Seasons'
import styles from './LocationCard.module.scss'
import {
  locationCover,
  markings,
  nights,
  water,
  waterIcons,
  type CardData,
} from '@/locations/presentation'
import { locationHref } from '@/locations/routes'
import { fallbackCoverFor } from '@/api/images'
import { accommodationAppearance } from '@/icons/accommodation'
import { accommodationType } from '@/hiking/presentation'
import { Flag } from '@/components/Flag/Flag'

import { ButtonLink } from '@/components/Button/Button'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { Link } from '@/i18n/navigation'

export function LocationPhoto({ item, hero = false }: { item: CardData; hero?: boolean }) {
  const t = useTranslations('Site.locations')
  const [failed, setFailed] = useState(false)
  const fallback = fallbackCoverFor(item.terrain === 'mountain')
  const variant = hero ? 'desktop' : 'card'
  const source =
    failed && item.location.published ? fallback[variant] : locationCover(item, variant)
  if (!source || (failed && !item.location.published)) {
    return <span className={styles.missing}>{t('noPhoto')}</span>
  }

  return (
    <picture>
      {hero && !failed && (
        <source media="(max-width: 640px)" srcSet={locationCover(item, 'mobile') ?? undefined} />
      )}
      <RevealImage
        src={source}
        alt={hero ? item.location.name : ''}
        fill
        unoptimized
        fit="cover"
        loading={hero ? 'eager' : 'lazy'}
        fetchPriority={hero ? 'high' : 'auto'}
        onError={() => {
          setFailed(true)
        }}
      />
    </picture>
  )
}

function Badges({ item }: { item: CardData }) {
  const { location, waymarking } = item
  const t = useTranslations('Site')
  const Way = waymarking && markings[waymarking]

  return (
    <div className={styles.badges}>
      {!location.published && <PublicHikeStatus status="draft" appearance="inverted" />}
      <span>
        {location.kind === 'area' ? (
          <IconPolygon aria-hidden="true" />
        ) : (
          <IconRoute color="var(--color-orange)" aria-hidden="true" />
        )}
        {t(`locationKind.${location.kind}`)}
      </span>
      {Way && (
        <span>
          <Way
            aria-hidden="true"
            color={waymarking === 'unmarked' ? 'currentColor' : 'var(--color-orange)'}
          />
          {t(`locations.waymarking.${waymarking}`)}
        </span>
      )}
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
                : (drinking ? water : nights).map((option) => {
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
                        <Icon aria-hidden="true" size={23} />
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
function Footer({ item }: { item: CardData }) {
  const t = useTranslations('Site.locations')
  const names = new Intl.DisplayNames(useLocale(), { type: 'region' })

  return (
    <div className={styles.footer}>
      <span className={styles.region}>
        <span>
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
        {item.terrain && t(`terrain.${item.terrain}`)}
      </span>
      <Seasons months={item.location.hiking_months} />
    </div>
  )
}

export function LocationCard({
  item,
  excluded = false,
  preview = false,
}: {
  item: CardData
  excluded?: boolean
  preview?: boolean
}) {
  const t = useTranslations('Site.locations')
  const { location, terrain } = item
  const href = locationHref(location)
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
        {!preview && <strong className={styles.name}>{location.name}</strong>}
      </div>
      {preview ? (
        <div className={styles.previewCopy}>
          <strong>{location.name}</strong>
          <ButtonLink size="small" href={href}>
            {t(`view.${location.kind}`)}
            <IconArrowRight size={16} aria-hidden="true" />
          </ButtonLink>
        </div>
      ) : (
        <PracticalBody location={location} />
      )}
      <Footer item={item} />
    </div>
  )

  return excluded || preview ? (
    card
  ) : (
    <Link href={href} prefetch={false} className={styles.link}>
      {card}
    </Link>
  )
}
