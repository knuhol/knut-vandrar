import { useLocale, useTranslations } from 'next-intl'

import styles from './HikeLocator.module.scss'

import type { CollectionHike } from '@/api/hikes'
import { locatorArtwork } from '@/maps/locator/geography'

export function HikeLocator({ hike }: { hike: CollectionHike }) {
  const t = useTranslations('Site.hikeCollection.locator')
  const locale = useLocale()
  const names = new Intl.DisplayNames(locale, { type: 'region' })
  const loop =
    hike.start && hike.end
      ? Math.abs(hike.start[0] - hike.end[0]) < 0.001 &&
        Math.abs(hike.start[1] - hike.end[1]) < 0.001
      : Boolean(hike.start_name && hike.start_name === hike.end_name)
  const points = hike.start ? [hike.start] : []
  const artwork = locatorArtwork(hike.country_codes, points)
  const countryCodes = artwork?.codes ?? hike.country_codes
  const country = countryCodes.length === 1 ? names.of(countryCodes[0]) : undefined
  const region = artwork?.region
  const regionName = region?.names[locale] ?? region?.names.en
  const designation = region?.designation
    ? t('administrativeDesignation', {
        kind: region.designation.toLowerCase(),
        original: region.designation,
      })
    : undefined
  const regionLabel =
    regionName && designation && !regionName.toLowerCase().includes(designation.toLowerCase())
      ? t('administrativeName', { name: regionName, designation })
      : regionName
  const scope =
    countryCodes.length > 1
      ? countryCodes.length > 3
        ? t('countries', { count: countryCodes.length })
        : countryCodes.map((code) => names.of(code)).join(' · ')
      : regionLabel
  const area = hike.location_name || hike.geographic_label
  const itinerary = loop
    ? [{ label: t('loop'), place: hike.start_name || hike.end_name }]
    : [
        { label: t('from'), place: hike.start_name },
        { label: t('to'), place: hike.end_name },
      ]
  const knownItinerary = itinerary.filter(({ place }) => Boolean(place))
  const places =
    knownItinerary.length > 0 ? knownItinerary : area ? [{ label: t('area'), place: area }] : []

  return (
    <div className={styles.locator} data-multiple-countries={countryCodes.length > 1 || undefined}>
      {artwork && (
        <svg
          className={styles.geography}
          viewBox={`0 0 ${String(artwork.width)} ${String(artwork.height)}`}
          aria-hidden="true"
          data-regional={artwork.regional}
          data-single-country={artwork.codes.length === 1 || undefined}
        >
          {artwork.regional && (
            <path d={artwork.countries} className={styles.countries} fillRule="evenodd" />
          )}
          {artwork.highlights && (
            <path d={artwork.highlights} className={styles.highlights} fillRule="evenodd" />
          )}
          {artwork.boundaries && <path d={artwork.boundaries} className={styles.boundaries} />}
          {artwork.markers.map(([x, y]) => (
            <circle key={[x, y].join(',')} cx={x} cy={y} r={4} className={styles.pin} />
          ))}
        </svg>
      )}
      {scope && <p className={styles.scope}>{scope}</p>}
      {country && <p className={styles.country}>{country}</p>}
      {places.length > 0 && (
        <dl className={styles.itinerary}>
          {places.map(({ label, place }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{place}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
