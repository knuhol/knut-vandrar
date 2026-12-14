import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import {
  HikeJourney,
  hasHikeJourney,
} from '@/app/[locale]/hikes/[slug]/components/HikeJourney/HikeJourney'
import type { HikeDetails } from '@/hiking/details'
import { messages } from '@/i18n/messages'

const loop: HikeDetails = {
  tags: [{ id: 'loop', name: 'Loop', icon: 'repeat' }],
  namedRoute: null,
  stages: null,
  achievements: [],
  overnights: [],
}

test('shows a loop in hike route details even without a location or other journey facts', () => {
  expect(hasHikeJourney(loop)).toBe(true)
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <HikeJourney details={loop} status="completed" />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText('Loop')).toBeInTheDocument()
})

test('omits the route section when the hike has no journey details', () => {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <HikeJourney details={{ ...loop, tags: [] }} status="completed" />
    </NextIntlClientProvider>,
  )
  expect(container).toBeEmptyDOMElement()
})
