import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Seasons } from '@/components/LocationCard/Seasons'
import { messages } from '@/i18n/messages'

function seasons(months: number[], dots = true) {
  return (
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Seasons months={months} dots={dots} />
    </NextIntlClientProvider>
  )
}

test('lights the shared Hike icons and their individual months in winter-first order', () => {
  const months = [2, 3, 4, 5, 9, 10]
  const { container, rerender } = render(seasons(months))
  const groups = () => Array.from(container.querySelectorAll('[data-light]'))
  const lights = () => groups().map((group) => group.getAttribute('data-light'))

  expect(lights()).toEqual(['right', 'full', 'none', 'left'])
  expect(groups().map((group) => group.querySelectorAll('[data-active]').length)).toEqual([
    1, 3, 0, 2,
  ])
  expect(container.querySelector('.tabler-icon-leaf-maple')).toHaveAttribute('stroke-width', '2')

  rerender(seasons(months, false))
  expect(lights()).toEqual(['right', 'full', 'none', 'left'])
  expect(container.querySelector('[data-active]')).toBeNull()

  rerender(seasons([12, 2, 4]))
  expect(lights()).toEqual(['edges', 'middle', 'none', 'none'])
})
