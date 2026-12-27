import { getTranslations } from 'next-intl/server'
import { IconArrowRight } from '@tabler/icons-react'
import styles from './SeasonalLocations.module.scss'
import { getRecommendations } from '@/api/locations'
import type { Locale } from '@/i18n/routing'
import { Heading } from '@/components/Heading/Heading'
import { ButtonLink } from '@/components/Button/Button'
import { HikeCardBrowse } from '@/components/HikeCard/HikeCardBrowse'
import grid from '@/components/HikeCard/HikeCard.module.scss'
import { LocationCard } from '@/components/LocationCard/LocationCard'
import { cardData } from '@/locations/cardData'

export async function SeasonalLocations({ locale }: { locale: Locale }) {
  const result = await getRecommendations(locale).catch(() => null)
  if (!result?.locations.length) {
    return null
  }
  const { locations, season } = result
  const t = await getTranslations({ locale, namespace: 'Site.locations' })
  const month = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'Europe/Stockholm',
  }).format(new Date())

  return (
    <section
      aria-labelledby="seasonal-heading"
      className={styles.section}
      data-count={locations.length}
    >
      <div className={styles.intro}>
        <Heading as="h2" id="seasonal-heading" eyebrow={t('picks', { month })}>
          {t(season)}
        </Heading>
        <p>{t('recommend')}</p>
      </div>
      <div className={styles.cards}>
        <HikeCardBrowse label={t(season)} locations>
          <div className={grid.grid} data-count={locations.length}>
            {locations.map((item) => (
              <LocationCard key={item.location.id} item={cardData(item)} />
            ))}
          </div>
        </HikeCardBrowse>
      </div>
      <div className={styles.action}>
        <ButtonLink variant="tertial" href="/locations">
          {t('exploreAll')}
          <IconArrowRight size={20} aria-hidden="true" />
        </ButtonLink>
      </div>
    </section>
  )
}
