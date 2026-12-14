import { IconInfoCircle } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import styles from './TrailRatings.module.scss'
import { Disclosure } from '@/components/Disclosure/Disclosure'
import { Heading } from '@/components/Heading/Heading'
import { StarRating } from '@/components/StarRating/StarRating'
import type { TrailRatings as Ratings } from '@/hiking/presentation'

const categories = [
  'facilities',
  'maintenance',
  'resupplies',
  'publicTransport',
  'difficulty',
] as const satisfies readonly (keyof Ratings)[]

export function TrailRatings({ ratings }: { ratings: Ratings }) {
  const t = useTranslations('Site.trailRatings')

  return (
    <section>
      <Heading as="h3" tone="brand">
        {t('title')}
      </Heading>
      <p className={styles.introduction}>{t('intro')}</p>
      <ul className={styles.ratings}>
        {categories
          .filter((category) => ratings[category] !== null)
          .map((category) => (
            <li key={category}>
              <Disclosure>
                <summary className={styles.summary} data-category={category}>
                  <span className={styles.label}>{t(`${category}.label`)}</span>
                  <span className="visually-hidden">{t('moreInfo')}</span>
                  <IconInfoCircle className={styles.icon} aria-hidden="true" />
                </summary>
                <p className={styles.description}>{t(`${category}.description`)}</p>
              </Disclosure>
              <StarRating
                value={ratings[category] ?? 0}
                tone={category === 'difficulty' ? 'caution' : 'default'}
              />
            </li>
          ))}
      </ul>
    </section>
  )
}
