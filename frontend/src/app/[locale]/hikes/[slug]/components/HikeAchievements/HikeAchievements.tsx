import { useTranslations } from 'next-intl'

import styles from './HikeAchievements.module.scss'
import { FactTag } from '../FactTag/FactTag'

import { SupportedIcon } from '@/icons/SupportedIcon'
import { Heading } from '@/components/Heading/Heading'
import type { HikeDetails } from '@/hiking/details'
import type { Hike } from '@/api/hikes'

export function HikeAchievements({
  details,
  status,
}: {
  details: HikeDetails
  status: Hike['status']
}) {
  const t = useTranslations('Site.achievements')
  const isActive = status === 'planned' || status === 'ongoing'
  const items = details.achievements

  if (items.length === 0) {
    return null
  }

  return (
    <section>
      <div className={styles.heading}>
        <Heading as="h3" tone="brand">
          {t('title')}
        </Heading>
        {isActive && <p className={styles.introduction}>{t('goals')}</p>}
      </div>
      <ul className={styles.achievements}>
        {items.map(({ id, title, description, icon }) => (
          <li key={id} className={styles.achievement}>
            <FactTag kind="milestone">
              <SupportedIcon icon={icon} className={styles.icon} aria-hidden="true" />
              <span className={styles.label}>
                {title}
                {description && <span className={styles.detail}>{description}</span>}
              </span>
            </FactTag>
          </li>
        ))}
      </ul>
    </section>
  )
}
