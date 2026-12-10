import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { HikeCardLink } from '@/components/HikeCard/HikeCardLink'
import { HikeSelectionProvider, useHikeSelection } from '@/components/HikeCard/HikeSelection'
import { prefetchHikeCover } from '@/hiking/prefetchCovers'
import { messages } from '@/i18n/messages'

jest.mock('@/hiking/prefetchCovers', () => ({ prefetchHikeCover: jest.fn() }))
jest.mock('@/i18n/navigation', () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.ComponentProps<'a'> & { href: { params: { slug: string } } }) => (
    <a {...props} href={`/en/hikes/${href.params.slug}`}>
      {children}
    </a>
  ),
}))

const covers = {
  full: 'https://api.example.test/cover?v=large',
  desktop: 'https://api.example.test/cover?variant=desktop&v=desktop',
  mobile: 'https://api.example.test/cover?variant=mobile&v=medium',
  card: 'https://api.example.test/cover?variant=card&v=small',
}

function Card() {
  const { id, select } = useHikeSelection()
  return (
    <>
      <HikeCardLink id="example" slug="example" category="day" covers={covers} titleId="hike-title">
        <h3 id="hike-title">View example</h3>
      </HikeCardLink>
      <button
        type="button"
        onClick={() => {
          select(id ? null : 'example')
        }}
      >
        Select from map
      </button>
    </>
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <HikeSelectionProvider>
        <Card />
      </HikeSelectionProvider>
    </NextIntlClientProvider>,
  )
})

test.each([fireEvent.focus, fireEvent.pointerEnter])(
  'warms the cover on card intent',
  (trigger) => {
    expect(prefetchHikeCover).not.toHaveBeenCalled()
    trigger(screen.getByRole('link', { name: 'View example' }))
    expect(prefetchHikeCover).toHaveBeenCalledWith(covers, 'high')
  },
)

test('exposes persistent map selection independently of focus', () => {
  const card = screen.getByRole('link', { name: 'View example' })
  const label = screen.getByText('Selected on the map')
  expect(card).not.toHaveAttribute('data-map-selected')
  expect(label).toHaveAttribute('hidden')
  const toggle = screen.getByRole('button', { name: 'Select from map' })
  fireEvent.click(toggle)
  expect(card).toHaveAttribute('data-map-selected', 'true')
  expect(card).toHaveAccessibleDescription('Selected on the map')
  expect(label).not.toHaveAttribute('hidden')
  fireEvent.click(toggle)
  expect(card).not.toHaveAccessibleDescription()
  expect(label).toHaveAttribute('hidden')
  expect(screen.getByText('Selected on the map')).toBe(label)
})
