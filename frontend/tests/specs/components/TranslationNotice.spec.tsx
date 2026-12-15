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
    '/cs/poznamky-k-prekladum',
  )
})

test.each(['sv', 'en'] as const)('%s has neither Czech-only content nor a notes link', (locale) => {
  render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]}>
      <TranslationNotice />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByRole('button'))
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

test.each([
  [
    'en',
    false,
    'Translated from Czech',
    'I wrote this article in Czech, and the English version was translated directly from the original.',
  ],
  [
    'sv',
    false,
    'Översatt från tjeckiska',
    'Jag skrev den här artikeln på tjeckiska och den svenska versionen har översatts direkt från originaltexten.',
  ],
  [
    'sv',
    true,
    'Översatt från engelska',
    'Jag skrev den här artikeln på engelska och den svenska versionen har översatts från originaltexten.',
  ],
] as const)('uses the verified origin for %s / legacy: %s', (locale, legacy, label, copy) => {
  render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]}>
      <TranslationNotice legacy={legacy} />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: label }))
  expect(screen.getByText(copy)).toBeVisible()
})
