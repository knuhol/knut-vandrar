import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import type { ComponentProps } from 'react'

import { HikeLiveBadge } from '@/app/[locale]/components/HikeLiveBadge/HikeLiveBadge'
import { ActivityContext } from '@/components/HikeActivity'
import { Navigation } from '@/components/Navigation/Navigation'
import { OngoingHikeLink } from '@/components/Navigation/OngoingHikeLink'
import { LanguageSwitcher } from '@/components/LanguageSwitcher/LanguageSwitcher'
import { KeyboardShortcuts } from '@/components/KeyboardShortcuts/KeyboardShortcuts'
import { authorPortrait } from '@/config/authorPortrait'
import { messages } from '@/i18n/messages'

const mockPush = jest.fn()
const mockLoadOverviewGeometry = jest
  .fn<Promise<Record<string, never>>, [string]>()
  .mockResolvedValue({})
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')

jest.mock('@/config/breakpoints', () => ({
  responsiveMedia: {
    tablet: '(min-width: 641px)',
    desktop: '(min-width: 1001px)',
    contentColumns: '(min-width: 832px)',
  },
}))

afterEach(() => {
  if (originalMatchMedia) {
    Object.defineProperty(window, 'matchMedia', originalMatchMedia)
  } else {
    Reflect.deleteProperty(window, 'matchMedia')
  }
})

jest.mock('next/navigation', () => ({
  usePathname: () => '/en',
  useParams: () => ({ slug: 'forest-trail' }),
  useRouter: () => ({ push: mockPush }),
}))
jest.mock('@/locations/overviewGeometry', () => ({
  loadOverviewGeometry: (locale: string) => mockLoadOverviewGeometry(locale),
}))

jest.mock('@/i18n/navigation', () => ({
  usePathname: () => '/hikes/[slug]',
  getPathname: ({ href }: { href: { params: { slug: string } } }) =>
    `/en/hikes/${href.params.slug}`,
  Link: ({
    href,
    children,
    onClick,
    onNavigate,
    ...props
  }: Omit<ComponentProps<'a'>, 'href'> & {
    onNavigate?: () => void
    href:
      string | { pathname: string; hash: string } | { pathname: string; params: { slug: string } }
  }) => {
    let destination
    if (typeof href === 'string') {
      destination = href
    } else if ('params' in href) {
      destination = `/en/hikes/${href.params.slug}`
    } else {
      destination = `/en#${href.hash}`
    }

    return (
      <a
        {...props}
        href={destination}
        onClick={(event) => {
          onClick?.(event)
          if (onNavigate && !event.defaultPrevented) {
            event.preventDefault()
            onNavigate()
          }
        }}
      >
        {children}
      </a>
    )
  },
}))

test('hovering About me preloads the responsive portrait', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Navigation locale="en" />
    </NextIntlClientProvider>,
  )

  fireEvent.pointerEnter(screen.getByRole('link', { name: 'About me' }))

  const hint = document.head.querySelector(
    'link[rel="preload"][as="image"][imagesrcset*="knut.webp"]',
  )
  expect(hint).toHaveAttribute('imagesizes', authorPortrait.sizes)
})

test('starts loading map geometry when the visitor follows Locations', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Navigation locale="en" />
    </NextIntlClientProvider>,
  )
  const link = screen.getByRole('link', { name: 'Locations' })

  fireEvent.pointerEnter(link)
  expect(mockLoadOverviewGeometry).not.toHaveBeenCalled()

  fireEvent.click(link)
  expect(mockLoadOverviewGeometry).toHaveBeenCalledTimes(1)
  expect(mockLoadOverviewGeometry).toHaveBeenCalledWith('en')
})

test('homepage shortcuts open the author and dedicated Hikes pages', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Navigation locale="en" />
    </NextIntlClientProvider>,
  )
  const author = screen.getByRole('link', { name: 'About me' })
  const hikes = screen.getByRole('link', { name: 'Hikes' })
  const visit = jest.fn((event: Event) => {
    event.preventDefault()
  })
  author.addEventListener('click', visit)
  hikes.addEventListener('click', visit)
  jest.useFakeTimers()
  try {
    fireEvent.keyDown(window, { key: 'a' })
    expect(visit).not.toHaveBeenCalled()
    act(() => {
      jest.runOnlyPendingTimers()
    })
    fireEvent.keyDown(window, { key: 'h' })
  } finally {
    jest.useRealTimers()
  }
  expect(visit).toHaveBeenCalledTimes(2)
  expect(hikes).toHaveAttribute('href', '/hikes')
})

test('turning off single-character shortcuts preserves Shift+AA and the shortcut help button', () => {
  window.history.replaceState(null, '', '/en')
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Navigation locale="en" />
      <KeyboardShortcuts />
    </NextIntlClientProvider>,
  )
  const dialog = container.querySelector('dialog')
  if (!dialog) {
    throw new Error('Missing shortcut help dialog')
  }
  expect(screen.getByText('Show the whole trail')).toBeInTheDocument()
  dialog.showModal = jest.fn(() => {
    dialog.open = true
  })
  dialog.close = jest.fn(() => {
    dialog.open = false
  })
  const open = jest.spyOn(window, 'open').mockReturnValue(null)
  const visit = jest.fn((event: Event) => {
    event.preventDefault()
  })
  const author = screen.getByRole('link', { name: 'About me' })
  author.addEventListener('click', visit)
  screen.getByRole('link', { name: 'Hikes' }).addEventListener('click', visit)

  jest.useFakeTimers()
  try {
    expect(screen.getByRole('link', { name: 'About me' })).toHaveAttribute('aria-keyshortcuts', 'A')
    expect(screen.getByRole('link', { name: 'Hikes' })).toHaveAttribute('aria-keyshortcuts', 'H')
    expect(container.querySelector('nav kbd')).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: '?', shiftKey: true })
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Enable single-character page shortcuts' }),
    )
    expect(window.localStorage.getItem('character-shortcuts')).toBe('off')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(dialog).not.toHaveAttribute('open')
    expect(author).not.toHaveAttribute('aria-keyshortcuts')
    expect(screen.getByRole('link', { name: 'Hikes' })).not.toHaveAttribute('aria-keyshortcuts')
    fireEvent.keyDown(window, { key: 'a' })
    act(() => {
      jest.runOnlyPendingTimers()
    })
    fireEvent.keyDown(window, { key: 'h' })
    expect(visit).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'A', shiftKey: true })
    fireEvent.keyDown(window, { key: 'A', shiftKey: true })
    expect(open).toHaveBeenCalledWith('/admin', '_blank', 'noopener')
    fireEvent.keyDown(window, { key: '?', shiftKey: true })
    expect(dialog).not.toHaveAttribute('open')
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    expect(dialog).toHaveAttribute('open')
  } finally {
    jest.useRealTimers()
    window.localStorage.removeItem('character-shortcuts')
  }
})

test.each([
  ['sv', 'en'],
  ['en', 'cs'],
  ['cs', 'sv'],
] as const)('L switches from %s to %s in menu order', (locale, target) => {
  render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]}>
      <LanguageSwitcher locale={locale} />
    </NextIntlClientProvider>,
  )
  fireEvent.keyDown(window, { key: 'l' })
  const query = new URLSearchParams({
    locale,
    target,
    pathname: '/hikes/[slug]',
    params: JSON.stringify({ slug: 'forest-trail' }),
    fallback: 'home',
  })
  expect(mockPush).toHaveBeenCalledWith(`/api/language?${query.toString()}`, { scroll: false })
})

test('the language menu uses decorative flags and preserves the selected option', async () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <LanguageSwitcher locale="en" />
    </NextIntlClientProvider>,
  )

  const trigger = screen.getByRole('button', { name: messages.en.Site.language })
  expect(trigger.querySelector('img')).toMatchObject({ alt: '' })
  expect(trigger.querySelector('img')).toHaveAttribute('src', '/assets/flags/gb.svg')
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })

  for (const [locale, country] of [
    ['en', 'gb'],
    ['sv', 'se'],
    ['cs', 'cz'],
  ] as const) {
    const option = await screen.findByRole('menuitem', { name: messages.en.Site.languages[locale] })
    expect(option.querySelector('img')).toMatchObject({ alt: '' })
    expect(option.querySelector('img')).toHaveAttribute('src', `/assets/flags/${country}.svg`)
    expect(option.getAttribute('aria-current')).toBe(locale === 'en' ? 'true' : null)
  }
})

test('selecting Hikes closes the main menu and releases its scroll lock', async () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Navigation locale="en" />
    </NextIntlClientProvider>,
  )
  fireEvent.keyDown(screen.getByRole('button', { name: 'Navigation' }), { key: 'ArrowDown' })
  const item = await screen.findByRole('menuitem', { name: 'Hikes' })
  expect(item).toHaveAttribute('href', '/hikes')
  item.addEventListener('click', (event) => {
    event.preventDefault()
  })
  fireEvent.click(item)
  await waitFor(() => {
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(document.body).not.toHaveAttribute('data-scroll-locked')
  })
})

test('links to the ongoing hike from its header button', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <OngoingHikeLink locale="en" slug="forest-trail" />
    </NextIntlClientProvider>,
  )

  const link = screen.getByRole('link', { name: 'I’m hiking!' })
  expect(link).toHaveAttribute('href', '/en/hikes/forest-trail')
  expect(link.querySelector('[aria-hidden="true"]')?.firstElementChild).toBeInTheDocument()
  expect(link.querySelector('[data-live-indicator]')).not.toBeInTheDocument()
})

test('the compact ongoing hike link keeps the full accessible label', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <OngoingHikeLink locale="en" slug="forest-trail" sending />
    </NextIntlClientProvider>,
  )

  const link = screen.getByRole('link', { name: 'I’m hiking!' })
  expect(link).toHaveTextContent('Hiking')
  expect(link.querySelector('[data-live-indicator]')).toBeInTheDocument()
})

test.each([true, false])(
  'the card only shows Live for its own fresh tracking status (%s)',
  (sending) => {
    render(
      <NextIntlClientProvider locale="en" messages={messages.en}>
        <ActivityContext.Provider value={{ slug: 'forest-trail', sending }}>
          <HikeLiveBadge slug="forest-trail" />
          <HikeLiveBadge slug="another-hike" />
        </ActivityContext.Provider>
      </NextIntlClientProvider>,
    )

    expect(screen.queryAllByText('Live')).toHaveLength(sending ? 1 : 0)
    if (sending) {
      expect(screen.getByText('Live').closest('[data-status]')).toHaveAttribute(
        'data-status',
        'live',
      )
    }
  },
)
