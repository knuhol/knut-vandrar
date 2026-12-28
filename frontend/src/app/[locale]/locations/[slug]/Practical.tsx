import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { TrailRatings } from '../../hikes/[slug]/components/TrailRatings/TrailRatings'
import styles from './Destination.module.scss'
import type { Destination } from '@/api/locations'
import { locationPresentation, accommodationType } from '@/hiking/presentation'
import { Heading } from '@/components/Heading/Heading'
import { Seasons } from '@/components/LocationCard/Seasons'
import { waterIcons } from '@/icons/hiking'
import { accommodationAppearance } from '@/icons/accommodation'
import { monthName, monthRange, nights } from '@/locations/presentation'

export function Practical({ item }: { item: Destination }) {
  const { location, terrain } = item
  const t = useTranslations('Site')
  const format = useFormatter()
  const locale = useLocale()
  const { details, ratings } = locationPresentation(location)
  const months = details.hikingMonths
  const formatter = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
    dateStyle: 'long',
    timeZone: 'UTC',
  })
  const checked = location.information_checked_at
  const assessed = location.ratings?.assessed_at
  const sameDate = checked && assessed && checked.slice(0, 10) === assessed.slice(0, 10)
  const sources = details.waterSources
  const overnight = nights.filter((key) => location.overnight_options.includes(key))

  return (
    <div className={styles.practical}>
      <div className={styles.facts}>
        <Heading as="h3">{t('locations.onFoot')}</Heading>
        <div className={styles.season}>
          <strong>{months.length > 0 ? monthRange(format, months) : t('locations.unknown')}</strong>
          <Seasons months={months} dots={false} />
        </div>
        {months.length > 0 && (
          <ul className={styles.months}>
            {Array.from({ length: 12 }, (_, index) => (
              <li
                key={index}
                data-active={months.includes(index + 1) || undefined}
                aria-label={t(
                  months.includes(index + 1)
                    ? 'practicalities.inSeason'
                    : 'practicalities.outsideSeason',
                  { month: monthName(format, index + 1) },
                )}
              >
                {monthName(format, index + 1, 'short')}
              </li>
            ))}
          </ul>
        )}
        {months.length > 0 && <p className={styles.guidance}>{t('practicalities.seasonNote')}</p>}
        {details.seasonNote && <p>{details.seasonNote}</p>}
        <div className={styles.supplies}>
          <div>
            <Heading as="h3">{t('practicalities.water')}</Heading>
            {sources.length > 0 ? (
              <ul>
                {sources.map((key) => {
                  const Icon = waterIcons[key]
                  return (
                    <li key={key}>
                      <Icon aria-hidden="true" stroke={1.5} />
                      {t(`practicalities.waterSources.${key}`)}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p>
                {t(
                  location.water_sources_status === 'unknown'
                    ? 'locations.unknown'
                    : 'locations.none',
                )}
              </p>
            )}
          </div>
          <div>
            <Heading as="h3">{t('practicalities.overnights')}</Heading>
            {overnight.length > 0 ? (
              <ul>
                {overnight.map((key) => {
                  const { Icon, label } = accommodationAppearance(accommodationType(key))
                  return (
                    <li key={key}>
                      <Icon aria-hidden="true" stroke={1.5} />
                      {t(`accommodation.${label}`)}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p>
                {t(
                  location.overnight_options_status === 'unknown'
                    ? 'locations.unknown'
                    : 'locations.none',
                )}
              </p>
            )}
          </div>
        </div>
        {(details.overnightRestrictions.length > 0 || details.overnightNote) && (
          <div className={styles.rules}>
            <Heading as="h3">{t('locations.rules')}</Heading>
            <p>
              {[
                ...details.overnightRestrictions.map((key) =>
                  t(`practicalities.restrictions.${key}`),
                ),
                details.overnightNote,
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
          </div>
        )}
      </div>
      <div className={styles.ratings} data-terrain={terrain}>
        <TrailRatings ratings={ratings} destination />
        {(checked || assessed) && (
          <div className={styles.dates}>
            {checked && (
              <p>
                {t(sameDate ? 'locations.verified' : 'locations.checked')}{' '}
                <time dateTime={checked}>{formatter.format(new Date(checked))}</time>
              </p>
            )}
            {assessed && !sameDate && (
              <p>
                {t('locations.assessed')}{' '}
                <time dateTime={assessed}>{formatter.format(new Date(assessed))}</time>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
