import { IconStar, IconStarFilled, IconStarHalfFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import styles from './StarRating.module.scss'

export function StarRating({
  value,
  tone = 'default',
  compact = false,
}: {
  compact?: boolean
  value: number
  tone?: 'default' | 'caution'
}) {
  const t = useTranslations('Site.starRating')
  const score = Math.round(Math.min(5, Math.max(0, value)) * 2) / 2

  if (value === -1) {
    return <p className={styles.unavailable}>{t('notApplicable')}</p>
  }

  return (
    <div>
      <span className="visually-hidden">{t('score', { value: score })}</span>
      <span className={styles.rating} aria-hidden="true">
        <span className={styles.stars} data-tone={tone} data-compact={compact || undefined}>
          {[1, 2, 3, 4, 5].map((star) => {
            let Icon
            if (score >= star) {
              Icon = IconStarFilled
            } else if (score >= star - 0.5) {
              Icon = IconStarHalfFilled
            } else {
              Icon = IconStar
            }

            return <Icon key={star} className={styles.star} />
          })}
        </span>
        {!compact && <span className={styles.score}>{t('numericScore', { value: score })}</span>}
      </span>
    </div>
  )
}
