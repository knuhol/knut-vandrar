import { createTranslator } from 'next-intl'

import {
  overnightDateLabel,
  overnightLabel,
  overnightNightRanges,
} from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/overnightLabels'
import { messages } from '@/i18n/messages'

test.each([
  ['en', 'Night', 'Nights'],
  ['sv', 'Natt', 'Nätterna'],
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
    expect(ranges).toEqual([[[1, 1]], [[3, 5]], [[6, 6]], []])
    const labels = ranges.map((stay) =>
      overnightLabel(
        stay,
        locale,
        (first, last) =>
          first === last
            ? translate('nightNumber', { number: first })
            : translate('nightRange', { first, last }),
        (numbers) => translate('nightList', { numbers }),
      ),
    )

    expect(labels).toEqual([`${night} 1`, `${nights} 3–5`, `${night} 6`, ''])
  },
)

test('nights keep their local date numbers through gaps, duplicate detections, and DST', () => {
  const startsAt = '2026-10-23T22:15:00Z'
  const zone = 'Europe/Stockholm'
  const confirmed = { overnight_dates: ['2026-10-24', '2026-10-26', '2026-10-27'] }
  const duplicate = { overnight_dates: [], provisional_date: '2026-10-27' }
  const beforeStart = { overnight_dates: ['2026-10-23'] }
  const [ranges] = overnightNightRanges([confirmed, duplicate], startsAt, zone)
  expect(overnightNightRanges([beforeStart, confirmed, duplicate], startsAt, zone)).toEqual([
    [],
    [
      [1, 1],
      [3, 4],
    ],
    [[4, 4]],
  ])
  expect(overnightNightRanges([duplicate], startsAt, zone)).toEqual([[[4, 4]]])
  expect(overnightNightRanges([confirmed], undefined, zone)).toEqual([[]])
  expect(overnightLabel(ranges, 'en', jest.fn(), (numbers) => `Nights ${numbers}`)).toBe(
    'Nights 1 and 3–4',
  )
  expect(overnightDateLabel(confirmed.overnight_dates, 'en-GB')).toMatch(
    /^24 Oct 2026 and 26\s*–\s*27 Oct 2026$/,
  )
})
