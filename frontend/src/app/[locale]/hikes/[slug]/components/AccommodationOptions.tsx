import { useTranslations } from 'next-intl'

import { FactItems } from './FactItems/FactItems'
import { accommodationOrder, type AccommodationType } from '@/hiking/details'
import { accommodationAppearance } from '@/icons/accommodation'

export function AccommodationOptions({
  options,
}: {
  options: { type: AccommodationType; count?: number }[]
}) {
  const t = useTranslations('Site.accommodation')
  const sortedOptions = [...options].sort(
    (a, b) => accommodationOrder[a.type] - accommodationOrder[b.type],
  )

  return (
    <FactItems
      items={sortedOptions.map(({ type, count }) => {
        const { Icon, label } = accommodationAppearance(type)

        return { id: type, label: t(label), count, icon: <Icon aria-hidden="true" /> }
      })}
    />
  )
}
