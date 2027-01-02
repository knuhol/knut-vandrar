import { fireEvent, render, screen } from '@testing-library/react'

import { AnalyticsPreference } from '@/app/analytics/opt-out/AnalyticsPreference'
import { messages } from '@/i18n/messages'

const copy = messages.en.Site.analyticsOptOut

beforeEach(() => {
  window.localStorage.clear()
})

test('opening the page opts out and explicit re-enabling clears the flag', () => {
  const view = render(<AnalyticsPreference messages={copy} />)

  expect(window.localStorage.getItem('umami.disabled')).toBe('1')
  expect(screen.getByRole('status')).toHaveTextContent(copy.disabled)

  fireEvent.click(screen.getByRole('button', { name: copy.enable }))

  expect(window.localStorage.getItem('umami.disabled')).toBeNull()
  expect(screen.getByRole('status')).toHaveTextContent(copy.enabled)

  view.unmount()
  render(<AnalyticsPreference messages={copy} />)
  expect(window.localStorage.getItem('umami.disabled')).toBe('1')
})

test('blocked storage never produces a success message', () => {
  jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError')
  })

  render(<AnalyticsPreference messages={copy} />)

  expect(screen.getByRole('status')).toHaveTextContent(copy.disableFailed)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('re-enabling reports failure if the flag remains in storage', () => {
  render(<AnalyticsPreference messages={copy} />)
  jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError')
  })

  fireEvent.click(screen.getByRole('button', { name: copy.enable }))

  expect(window.localStorage.getItem('umami.disabled')).toBe('1')
  expect(screen.getByRole('status')).toHaveTextContent(copy.enableFailed)
  expect(screen.getByRole('button', { name: copy.enable })).toBeEnabled()
})
