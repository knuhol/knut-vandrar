import { useTranslations } from 'next-intl'

import { FactItems } from './FactItems'
import { accommodationIconPaths } from './accommodationIconPaths'

import type { AccommodationType } from '@/hiking/details'

export function AccommodationOptions({
  options,
}: {
  options: { type: AccommodationType; count?: number }[]
}) {
  const t = useTranslations('Site.accommodation')

  return (
    <FactItems
      items={options.map(({ type, count }) => ({
        id: type,
        label: t(type),
        count,
        icon: (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={accommodationIconPaths[type]} />
          </svg>
        ),
      }))}
    />
  )
}
