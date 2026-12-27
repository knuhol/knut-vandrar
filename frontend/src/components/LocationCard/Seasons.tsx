import { IconSnowflake, IconSeedling, IconSun, IconLeaf } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'

import styles from './LocationCard.module.scss'
import { monthRange } from '@/locations/presentation'

const seasons = [
  [IconSnowflake, [12, 1, 2]],
  [IconSeedling, [3, 4, 5]],
  [IconSun, [6, 7, 8]],
  [IconLeaf, [9, 10, 11]],
] as const

function seasonLight([first, middle, last]: (boolean | undefined)[]) {
  if (first !== last) {
    return first ? 'left' : 'right'
  }
  if (middle) {
    return first ? 'full' : 'middle'
  }

  return first ? 'edges' : 'none'
}

export function Seasons({ months, dots = true }: { months: number[] | null; dots?: boolean }) {
  const locale = useLocale()
  const t = useTranslations('Site.locations')

  const season =
    months?.length === 12
      ? t('yearRound')
      : months?.length
        ? monthRange(locale, months)
        : t('unknown')
  return (
    <span className={styles.seasons}>
      <span className="visually-hidden">
        {t('onFoot')}: {season}
      </span>
      {seasons.map(([Icon, group]) => {
        const active = group.map((month) => months?.includes(month))

        return (
          <span
            key={group[0]}
            aria-hidden="true"
            className={styles.season}
            data-light={seasonLight(active)}
          >
            <Icon size={22} stroke={1.6} />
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
