import { IconSnowflake, IconSeedling, IconSun, IconLeafMaple } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import type { CSSProperties } from 'react'
import styles from './LocationCard.module.scss'
import { monthRange } from '@/locations/presentation'

const seasons = [
  [IconSnowflake, [12, 1, 2]],
  [IconSeedling, [3, 4, 5]],
  [IconSun, [6, 7, 8]],
  [IconLeafMaple, [9, 10, 11]],
] as const

export function Seasons({ months, dots = true }: { months: number[] | null; dots?: boolean }) {
  const locale = useLocale()
  const t = useTranslations('Site.locations')

  return (
    <span className={styles.seasons}>
      <span className="visually-hidden">
        {t('onFoot')}: {months?.length ? monthRange(locale, months) : t('unknown')}
      </span>
      {seasons.map(([Icon, group]) => {
        const bands = group.map(
          (month, index) =>
            `${months?.includes(month) ? 'black' : '#0005'} ${String((index * 100) / 3)}% ${String(((index + 1) * 100) / 3)}%`,
        )
        return (
          <span
            key={group[0]}
            aria-hidden="true"
            className={styles.season}
            style={{ '--months': `linear-gradient(to right,${bands.join(',')})` } as CSSProperties}
          >
            <Icon size={22} />
            {dots && (
              <span className={styles.dots}>
                {group.map((month) => (
                  <span key={month} data-active={months?.includes(month) || undefined} />
                ))}
              </span>
            )}
          </span>
        )
      })}
    </span>
  )
}
