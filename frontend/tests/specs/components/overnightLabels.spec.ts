import { createTranslator } from 'next-intl'

import {
  overnightLabels,
  overnightNightRanges,
} from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/overnightLabels'
import { messages } from '@/i18n/messages'

test.each([
  ['en', 'Night', 'Nights'],
  ['sv', 'Natt', 'Nätter'],
  ['cs', 'Noc', 'Noci'],
] as const)(
  'formats overnight labels in %s using the hike’s local dates',
  (locale, night, nights) => {
    const translate = createTranslator({
      locale,
      messages: messages[locale],
      namespace: 'Site.map',
    })
    const stays = [
      { name: 'Bosjön', overnight_dates: ['2026-09-17'] },
      {
        name: 'Garphyttedammen',
        overnight_dates: ['2026-09-19', '2026-09-20'],
        provisional_date: '2026-09-21',
      },
      { overnight_dates: [], provisional_date: '2026-09-22' },
      { name: 'Undated stay', overnight_dates: [] },
    ]
    const ranges = overnightNightRanges(stays, '2026-09-16T22:15:00Z', 'Europe/Stockholm')
    expect(ranges).toEqual([[1, 1], [3, 5], [6, 6], undefined])
    const labels = overnightLabels(ranges, (first, last) =>
      first === last
        ? translate('nightNumber', { number: first })
        : translate('nightRange', { first, last }),
    )

    expect(labels).toEqual([`${night} 1`, `${nights} 3–5`, `${night} 6`, ''])
  },
)
