import { useTranslations } from 'next-intl'

import { FactTag } from '../FactTag/FactTag'
import styles from './TrailTags.module.scss'
import { SupportedIcon } from '@/icons/SupportedIcon'
import type { Location } from '@/hiking/presentation'

export function TrailTags({
  tags,
  hero = false,
}: {
  hero?: boolean
  tags: NonNullable<Location['tags']>
}) {
  const t = useTranslations('Site.trailTags')

  return (
    <ul data-hero={hero || undefined} className={styles.tags} aria-label={t('label')}>
      {tags.map((tag) => (
        <li key={tag.id} className={styles.tag}>
          {hero ? (
            <>
              <SupportedIcon icon={tag.icon} className={styles.icon} />
              {tag.name}
            </>
          ) : (
            <FactTag
              kind="characteristic"
              adornment={<SupportedIcon icon={tag.icon} className={styles.icon} />}
            >
              {tag.name}
            </FactTag>
          )}
        </li>
      ))}
    </ul>
  )
}
