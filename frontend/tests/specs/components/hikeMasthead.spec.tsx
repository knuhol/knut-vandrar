import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import type { Hike } from '@/api/hikes'
import { HikeCoverPicture } from '@/app/[locale]/hikes/[slug]/components/HikeMasthead/HikeCoverPicture'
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

test.each([false, true])(
  'selects the fallback artwork from mountain classification %s',
  (mountainLocation) => {
    const { container } = render(
      <HikeCoverPicture covers={null} mountainLocation={mountainLocation} title="Hike" />,
    )
    const picture = container.querySelector('picture[data-engraving]')
    expect(picture).not.toBeNull()
    const sourceSet = picture?.querySelector('source')?.getAttribute('srcset') ?? ''
    expect(sourceSet).toContain('/api/hikes/fallback/cover-image')
    expect(sourceSet.includes('terrain=mountain')).toBe(mountainLocation)
  },
)

test.each([false, true])(
  'keeps photographic covers ahead of mountain classification %s',
  (mountainLocation) => {
    const covers = {
      full: '/photo.jpg',
      wide: '/photo.avif',
      desktop: '/desktop.jpg',
      mobile: '/mobile.jpg',
      card: '/card.jpg',
    }
    const { container } = render(
      <HikeCoverPicture covers={covers} mountainLocation={mountainLocation} title="Hike" />,
    )
    expect(container.querySelector('picture[data-engraving]')).toBeNull()
    expect(container.querySelector('source')?.getAttribute('srcset')).toBe(covers.wide)
  },
)
