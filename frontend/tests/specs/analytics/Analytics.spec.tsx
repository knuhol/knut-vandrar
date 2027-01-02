import { act, render, screen } from '@testing-library/react'
import { Analytics } from '@/app/[locale]/components/Analytics/Analytics'
import { stopAnalytics } from '@/analytics/umami'

let mockPathname = '/en'
let mockReady: (() => void) | undefined

jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }))
jest.mock('next/script', () => ({
  __esModule: true,
  default: ({ src, onReady, ...props }: { src: string; onReady: () => void }) => {
    mockReady = onReady
    return <span data-src={src} data-testid="umami-script" {...props} />
  },
}))

const config = {
  websiteId: 'b5e90f9a-26ed-4dc7-a4eb-241b22c5ca5d',
  scriptUrl: 'https://umami.vandrar.se/script.js',
}

beforeEach(() => {
  stopAnalytics()
  delete window.umami
  window.localStorage.clear()
  mockPathname = '/en'
  window.history.replaceState(null, '', '/en')
})

test('starts disabled, tracks readiness and navigation, and ignores callbacks after disabling', () => {
  const view = render(<Analytics config={null} />)
  expect(view.container).toBeEmptyDOMElement()
  view.rerender(<Analytics config={config} />)
  expect(screen.getByTestId('umami-script')).toHaveAttribute('data-src', config.scriptUrl)
  expect(screen.getByTestId('umami-script')).not.toHaveAttribute('data-auto-track')
  expect(screen.getByTestId('umami-script')).toHaveAttribute('data-auto-pageview', 'false')
  expect(screen.getByTestId('umami-script')).toHaveAttribute('data-performance', 'true')
  expect(screen.getByTestId('umami-script')).toHaveAttribute('data-website-id', config.websiteId)
  window.umami = { track: jest.fn() }
  act(() => {
    mockReady?.()
  })
  act(() => {
    mockReady?.()
  })
  expect(window.umami.track).toHaveBeenCalledTimes(1)
  window.history.pushState(null, '', '/en/about')
  mockPathname = '/en/about'
  view.rerender(<Analytics config={config} />)
  expect(window.umami.track).toHaveBeenCalledTimes(2)
  const lateReady = mockReady
  view.rerender(<Analytics config={null} />)
  act(() => {
    lateReady?.()
  })
  expect(window.umami.track).toHaveBeenCalledTimes(2)
  expect(window.umamiBeforeSend?.('event', {})).toBe(false)
})

test('unavailable storage does not prevent loading the cookie-free tracker', () => {
  window.localStorage.setItem('knut-analytics-consent', JSON.stringify({ choice: 'rejected' }))
  const storage = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  render(<Analytics config={config} />)
  expect(screen.getByTestId('umami-script')).toBeInTheDocument()
  expect(storage).toHaveBeenCalledWith('umami.disabled')
})

test('a saved opt-out skips the tracker across locales until the flag is removed', () => {
  window.localStorage.setItem('umami.disabled', '1')
  const view = render(<Analytics config={config} />)

  for (const locale of ['sv', 'cs', 'en']) {
    mockPathname = '/' + locale
    window.history.pushState(null, '', mockPathname)
    view.rerender(<Analytics config={config} />)
    expect(screen.queryByTestId('umami-script')).not.toBeInTheDocument()
  }

  act(() => {
    window.localStorage.removeItem('umami.disabled')
    window.dispatchEvent(new StorageEvent('storage', { key: 'umami.disabled' }))
  })
  expect(screen.getByTestId('umami-script')).toBeInTheDocument()
})

test.each(['en', 'sv', 'cs'])(
  'emits one homepage event for nested content in %s and none on detail pages',
  (locale) => {
    document.documentElement.lang = locale
    window.history.replaceState(null, '', '/' + locale + '#stories')
    const view = render(
      <>
        <Analytics config={config} />
        <button data-home-action="story_2">
          <span>Story</span>
        </button>
      </>,
    )
    const track = jest.fn()
    window.umami = { track }
    screen.getByText('Story').click()
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'homepage_action', data: { action: 'story_2', locale } }),
    )
    window.history.pushState(null, '', '/' + locale + '/about')
    screen.getByRole('button').click()
    expect(track).toHaveBeenCalledTimes(1)
    view.unmount()
    document.documentElement.removeAttribute('lang')
  },
)
