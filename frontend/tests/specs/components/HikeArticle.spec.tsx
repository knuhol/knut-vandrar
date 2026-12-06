import { render, screen, within } from '@testing-library/react'
import type * as NextNavigation from 'next/navigation'
import { NextIntlClientProvider } from 'next-intl'
import type { ComponentProps } from 'react'

import { HikeArticle } from '@/app/[locale]/hikes/[slug]/components/HikeArticle/HikeArticle'
import { messages } from '@/i18n/messages'
import type { Locale } from '@/i18n/routing'

jest.mock('next/navigation', () => ({
  ...jest.requireActual<typeof NextNavigation>('next/navigation'),
  usePathname: () => '/en/hikes/trail',
}))

jest.mock('@/components/Markdown/Markdown', () => ({
  Markdown: ({ children }: { children: string }) => <p>{children}</p>,
}))

jest.mock('@/config/authorPortrait', () => ({
  authorPortrait: { src: '/knut.webp' },
}))

function renderArticle(locale: Locale, article: Partial<ComponentProps<typeof HikeArticle>>) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]}>
      <article id="story">
        <HikeArticle showTranslationNotice={false} {...article} />
      </article>
    </NextIntlClientProvider>,
  )
}

test.each([
  ['en', 'About Knut Holm', '/en/about'],
  ['sv', 'Om Knut Holm', '/sv/om-mig'],
  ['cs', 'O Knutu Holmovi', '/cs/o-mne'],
] as const)('offers a single localized author link after the %s article', (locale, label, href) => {
  renderArticle(locale, { description: 'The last paragraph.' })

  const article = screen.getByRole('article')
  const link = within(article).getByRole('link', { name: label })
  expect(within(article).getAllByRole('link')).toEqual([link])
  expect(link).toHaveAttribute('href', href)
  expect(link.textContent).toBe('')
  expect(within(link).queryByRole('img')).not.toBeInTheDocument()
  expect(link.querySelector('img')).toHaveAttribute('alt', '')
  expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('The last paragraph.').compareDocumentPosition(link)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  )
})

test('omits the author link when the hike has no article', () => {
  renderArticle('en', { summary: null, description: '  ' })

  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

test('includes the author link when the article only has a summary', () => {
  renderArticle('en', { summary: 'A short hike report.' })

  expect(screen.getByRole('link', { name: 'About Knut Holm' })).toBeInTheDocument()
})
