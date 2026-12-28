import { useFormatter, useTranslations } from 'next-intl'

import styles from './LocationCard.module.scss'
import { seasonIcons } from '@/icons/hiking'
import { monthRange } from '@/locations/presentation'

const seasons = [
  [seasonIcons.winter, [12, 1, 2]],
  [seasonIcons.spring, [3, 4, 5]],
  [seasonIcons.summer, [6, 7, 8]],
  [seasonIcons.autumn, [9, 10, 11]],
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
  const format = useFormatter()
  const t = useTranslations('Site.locations')

  let season = t('unknown')
  if (months?.length) {
    season = months.length === 12 ? t('yearRound') : monthRange(format, months)
  }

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
            <Icon />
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
