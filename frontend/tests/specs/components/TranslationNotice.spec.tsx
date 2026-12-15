import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { TranslationNotice } from '@/app/[locale]/hikes/[slug]/components/TranslationNotice/TranslationNotice'
import { messages } from '@/i18n/messages'

test('Czech notice uses the approved production pop-up sections and footer link', () => {
  render(
    <NextIntlClientProvider locale="cs" messages={messages.cs}>
      <TranslationNotice />
    </NextIntlClientProvider>,
  )
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Proč tolik angličtiny?' }))
  const intro = screen.getByText('Články píšu nejdřív česky. Na hiky tedy chodím už v originále.')
  const description = screen.getByText(
    'Většinu hikovací terminologie jsem si totiž osvojil v angličtině a švédštině. Výrazy jako hike, trail nebo thru-hike používám naprosto přirozeně i v češtině, takže mi přijde celkem logické o hikování stejně tak i psát.',
  )
  const link = screen.getByRole('link', {
    name: 'Proč píšu hike a trail (včetně malého slovníčku)',
  })
  expect(intro.tagName).toBe('P')
  expect(intro.nextElementSibling).toBe(description)
  expect(intro.parentElement?.nextElementSibling).toContainElement(link)
  expect(link).toHaveAttribute('href', '/cs/poznamky-k-terminologii')
  expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
})

test.each([
  [
    'en',
    'Automated translation from Czech',
    'I write my articles in Czech and use AI to translate them into English. I review and refine the translations to preserve my voice and the meaning of the original text.',
  ],
  [
    'sv',
    'Automatisk översättning från tjeckiska',
    'Jag skriver mina artiklar på tjeckiska och använder AI för att översätta dem till svenska. Jag granskar och bearbetar översättningarna för att bevara min personliga ton och originaltextens innebörd.',
  ],
] as const)(
  'uses the exact editorial process notice without links in %s',
  (locale, title, copy) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages[locale]}>
        <TranslationNotice />
      </NextIntlClientProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: title }))
    expect(screen.getByText(copy)).toBeVisible()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  },
)
