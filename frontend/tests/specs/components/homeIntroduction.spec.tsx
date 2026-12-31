import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { Introduction } from '@/app/[locale]/components/Hero/Introduction'
import type { OngoingFacts } from '@/app/[locale]/components/Hero/ongoing'
import { ActivityContext } from '@/components/HikeActivity'
import { messages } from '@/i18n/messages'
import type { Locale } from '@/i18n/routing'

const replay: OngoingFacts = {
  slug: 'replay',
  hikeLocale: 'cs',
  awaiting: false,
  loop: true,
  sweden: false,
  place: 'Sörmlandsleden',
  kind: 'trail',
  distance: 588,
  start: 'Svarvaretorp',
}

function introduction(locale: Locale, facts = replay, sending = false) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="Europe/Stockholm">
      <ActivityContext.Provider value={{ slug: facts.slug, sending }}>
        <Introduction facts={facts} />
      </ActivityContext.Provider>
    </NextIntlClientProvider>
  )
}

test.each([
  ['en', 'I’m on Sörmlandsleden.'],
  ['cs', 'Jsem na trase Sörmlandsleden.'],
  ['sv', 'Jag är på Sörmlandsleden.'],
] as const)(
  'uses the verified trail and start for paused and live replays in %s',
  (locale, title) => {
    const { container, rerender } = render(introduction(locale))
    expect(screen.getByRole('heading')).toHaveTextContent(title)
    expect(container.querySelector('[data-home-action="hero_route"]')).toHaveAttribute(
      'href',
      '/cs/hiky/replay#map',
    )
    if (locale === 'cs') {
      expect(container.querySelector('p')).toHaveTextContent(
        'Jsem Knut. Jdu 588 km dlouhý okruh. Výchozím bodem je Svarvaretorp. Pořád jsem na trailu, jen se teď moje poloha neaktualizuje.',
      )
    }
    rerender(introduction(locale, replay, true))
    expect(screen.getByRole('heading')).toHaveTextContent(title)
    expect(container.querySelector('[data-home-action="hero_live"]')).toBeTruthy()
    expect(container.querySelector('p')).toHaveTextContent('Svarvaretorp')
  },
)

test('keeps Czech names intact and omits unavailable route facts', () => {
  const area = {
    ...replay,
    kind: 'area' as const,
    place: 'Glaskogen',
    start: 'Glava',
    sweden: true,
  }
  const { container, rerender } = render(introduction('cs', area))
  expect(screen.getByRole('heading')).toHaveTextContent('Jsem v oblasti Glaskogen.')
  expect(container.querySelector('p')).toHaveTextContent(
    'Jdu ve Švédsku 588 km dlouhý okruh. Výchozím bodem je Glava.',
  )
  rerender(introduction('cs', { ...replay, kind: undefined, place: 'Jämtland', start: undefined }))
  expect(screen.getByRole('heading')).toHaveTextContent('Jämtland')
  expect(container.querySelector('p')).toHaveTextContent('Jdu 588 km dlouhý okruh.')
  expect(container.querySelector('p')).not.toHaveTextContent('Výchozím bodem')
  rerender(
    introduction('cs', {
      ...replay,
      place: undefined,
      kind: undefined,
      loop: false,
      distance: undefined,
    }),
  )
  expect(screen.getByRole('heading')).toHaveTextContent('Právě hikuju.')
  expect(container.querySelector('p')).toHaveTextContent('Mým výchozím bodem je Svarvaretorp.')
})
