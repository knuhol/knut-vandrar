import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import type { Hike } from '@/api/hikes'
import { HikeMasthead } from '@/app/[locale]/hikes/[slug]/components/HikeMasthead/HikeMasthead'
import { messages } from '@/i18n/messages'

test.each([
  {
    name: 'duration in hours and minutes',
    statistics: { duration_minutes: 381, distance_km: 19.73, ascent_m: 498 },
    labels: ['6 hodin 21 minut', '20 km', '498 m'],
  },
  {
    name: 'duration in days',
    statistics: { duration_days: 3 },
    labels: ['3 dny'],
  },
  {
    name: 'distance and elevation without duration',
    statistics: { distance_km: 19.73, ascent_m: 498 },
    labels: ['20 km', '498 m'],
  },
  {
    name: 'distance without elevation',
    statistics: { distance_km: 19.73 },
    labels: ['20 km'],
  },
  {
    name: 'elevation without distance, including zero ascent',
    statistics: { ascent_m: 0 },
    labels: ['0 m'],
  },
  {
    name: 'no statistics',
    statistics: {},
    labels: [],
  },
])('renders the available hero statistics for $name', ({ statistics, labels }) => {
  const hike = {
    published: true,
    status: 'completed',
    translation: { title: 'Výlet', slug: 'vylet' },
    duration_days: null,
    duration_minutes: null,
    distance_km: null,
    ascent_m: null,
    ...statistics,
  } as Hike
  const { container } = render(
    <NextIntlClientProvider locale="cs" messages={messages.cs} timeZone="Europe/Stockholm">
      <HikeMasthead hike={hike} />
    </NextIntlClientProvider>,
  )
  const stats = container.querySelector('header [data-variant="cover"]')
  if (labels.length === 0) {
    expect(stats).toBeNull()
  } else {
    expect(Array.from(stats?.children ?? [], (item) => item.textContent)).toEqual(labels)
  }
})
