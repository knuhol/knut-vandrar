import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { TranslationNotice } from '@/app/[locale]/hikes/[slug]/components/TranslationNotice/TranslationNotice'
import { messages } from '@/i18n/messages'

test('Czech notice links to the Czech-only notes after opening', () => {
  render(
    <NextIntlClientProvider locale="cs" messages={messages.cs}>
      <TranslationNotice />
    </NextIntlClientProvider>,
  )
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByRole('link', { name: 'Proč píšu hike a trail' })).toHaveAttribute(
    'href',
    '/cs/poznamky-k-terminologii',
  )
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
