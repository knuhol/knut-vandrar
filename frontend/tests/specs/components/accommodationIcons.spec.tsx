import { createRef } from 'react'
import { render, screen, within } from '@testing-library/react'
import { IconBed, IconHelp, IconTent } from '@tabler/icons-react'
import { NextIntlClientProvider } from 'next-intl'

import type { Hike } from '@/api/hikes'
import { AccommodationOptions } from '@/app/[locale]/hikes/[slug]/components/AccommodationOptions'
import { accommodationType, hikePresentation } from '@/hiking/presentation'
import { accommodationAppearance } from '@/icons/accommodation'
import {
  IconEmergencyShelter,
  IconMountainHut,
  IconMountainStation,
  IconWildernessHut,
  IconWildernessHutPaid,
  IconWindshelter,
} from '@/icons/OutdoorIcons'
import { messages } from '@/i18n/messages'

test.each([
  ['tent', 'tent', IconTent],
  ['shelter', 'shelter', IconWindshelter],
  ['free_shelter_or_hut', 'shelter', IconWindshelter],
  ['wilderness_hut', 'wildernessHut', IconWildernessHut],
  ['rental_wilderness_hut', 'rentalWildernessHut', IconWildernessHutPaid],
  ['paid_shelter_or_hut', 'rentalWildernessHut', IconWildernessHutPaid],
  ['mountain_hut', 'mountainHut', IconMountainHut],
  ['other_paid_accommodation', 'paidAccommodation', IconBed],
  ['future_type', 'unknown', IconHelp],
  ['constructor', 'unknown', IconHelp],
] as const)('maps %s to %s in the shared registry', (kind, label, Icon) => {
  expect(accommodationType(kind)).toBe(label)
  expect(accommodationAppearance(label).Icon).toBe(Icon)
})

test.each(['tent', 'paidAccommodation', 'unknown'])(
  'uses the same Tabler paths for the %s map symbol and its React icon',
  (name) => {
    const { Icon, shapes } = accommodationAppearance(name)
    const { container } = render(<Icon />)
    const paths = [...container.querySelectorAll('path:not([stroke="none"])')]
    expect(shapes).toEqual(paths.map((path) => ['path', { d: path.getAttribute('d') }]))
  },
)

test.each([
  [IconWildernessHut, []],
  [IconWildernessHutPaid, ['M12 13.8L15.6 17.4M13.8 15.6L15.6 13.8']],
  [IconMountainHut, ['M7.5 10.2V17.4M16.5 10.2V17.4M7.5 12H16.5M7.5 15.6H16.5']],
  [IconMountainStation, ['M7.5 12V17.4M7.5 15.6H16.5V17.4M10.2 13.8H14.7Q16.5 13.8 16.5 15.6']],
  [IconEmergencyShelter, ['M12 11.1V16.5M9.3 13.8H14.7']],
] as const)(
  'preserves the common building outline and expected interior paths %#',
  (Icon, interiorPaths) => {
    const { container } = render(<Icon />)
    const paths = [...container.querySelectorAll('path')]
    expect(paths.map((path) => path.getAttribute('d'))).toEqual([
      'M3 10.2L12 3.9L21 10.2M4.8 9.3V20.1H19.2V9.3',
      ...interiorPaths,
    ])
    if (Icon === IconWildernessHutPaid) {
      expect(container.querySelector('circle')).toHaveAttribute('r', '2.25')
    }
  },
)

test('renders the inset windshelter with Tabler defaults and accepts icon props', () => {
  const ref = createRef<SVGSVGElement>()
  const { rerender } = render(<IconWindshelter ref={ref} />)
  const icon = ref.current
  expect(icon).toHaveAttribute('viewBox', '0 0 24 24')
  expect(icon).toHaveAttribute('width', '24')
  expect(icon).toHaveAttribute('height', '24')
  expect(icon).toHaveAttribute('fill', 'none')
  expect(icon).toHaveAttribute('stroke', 'currentColor')
  expect(icon).toHaveAttribute('stroke-width', '2')
  expect(icon).toHaveAttribute('stroke-linecap', 'round')
  expect(icon).toHaveAttribute('stroke-linejoin', 'round')
  expect(icon?.querySelector('path')).toHaveAttribute(
    'd',
    'M4.125 11.125L19.875 4.125M5.875 10.25V19.875H19.875',
  )

  rerender(<IconWindshelter ref={ref} size={16} stroke={1} color="green" title="Windshelter" />)
  expect(icon).toHaveAttribute('width', '16')
  expect(icon).toHaveAttribute('stroke-width', '1')
  expect(icon).toHaveAttribute('stroke', 'green')
  expect(icon?.querySelector('title')).toHaveTextContent('Windshelter')
})

test.each(['en', 'sv', 'cs'] as const)(
  'shows a localized fallback with a decorative icon in %s',
  (locale) => {
    const label = messages[locale].Site.accommodation.unknown
    render(
      <NextIntlClientProvider locale={locale} messages={messages[locale]}>
        <AccommodationOptions options={[{ type: accommodationType('future_type'), count: 2 }]} />
      </NextIntlClientProvider>,
    )
    const item = screen.getByRole('listitem')
    expect(within(item).getByText(label)).toBeVisible()
    expect(item.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(within(item).getByText('2')).toBeVisible()
  },
)

test('orders overnight tags from primitive to serviced accommodation regardless of counts', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <AccommodationOptions
        options={[
          { type: 'shelter', count: 14 },
          { type: 'unknown', count: 1 },
          { type: 'tent', count: 11 },
          { type: 'mountainHut', count: 2 },
          { type: 'paidAccommodation', count: 5 },
          { type: 'wildernessHut', count: 1 },
          { type: 'rentalWildernessHut', count: 3 },
        ]}
      />
    </NextIntlClientProvider>,
  )

  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    '11×Tent',
    '14×Shelter',
    '1×Wilderness hut',
    '3×Rental wilderness hut',
    '2×Mountain hut (paid)',
    '5×Other paid accommodation',
    '1×Unknown accommodation type',
  ])
})

test('preserves totals when older or unrecognized overnight types share a label', () => {
  const payload: unknown = {
    overnights: [
      { accommodation_type: 'free_shelter_or_hut', night_count: 2 },
      { accommodation_type: 'shelter', night_count: 3 },
      { accommodation_type: 'future_type_one', night_count: 1 },
      { accommodation_type: 'future_type_two', night_count: 4 },
    ],
  }

  expect(hikePresentation(payload as Hike).details.overnights).toEqual([
    { type: 'shelter', count: 5 },
    { type: 'unknown', count: 5 },
  ])
})
