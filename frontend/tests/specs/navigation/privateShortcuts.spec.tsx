import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { AdminShortcuts } from '@/app/admin/ui/AdminShortcuts'
import { useDraftHikesShortcut } from '@/navigation/useDraftHikesShortcut'
import { useRepeatedShortcut } from '@/navigation/useRepeatedShortcut'

jest.mock('next/navigation', () => ({ usePathname: () => '/en' }))

function pressTwice(key: string, shiftKey = false) {
  const event = { key: shiftKey ? key.toUpperCase() : key, shiftKey }
  fireEvent.keyDown(window, event)
  fireEvent.keyDown(window, event)
}

test('a double press takes precedence over the existing single press', () => {
  const double = jest.fn()
  const single = jest.fn()
  function Shortcut() {
    useRepeatedShortcut('a', double, single)
    return null
  }

  jest.useFakeTimers()
  try {
    render(<Shortcut />)
    fireEvent.keyDown(window, { key: 'a' })
    fireEvent.keyDown(window, { key: 'a', repeat: true })
    expect(double).not.toHaveBeenCalled()
    act(() => {
      jest.runOnlyPendingTimers()
    })
    expect(single).toHaveBeenCalledTimes(1)

    pressTwice('a')
    act(() => {
      jest.runOnlyPendingTimers()
    })
    expect(double).toHaveBeenCalledWith(false)
    expect(single).toHaveBeenCalledTimes(1)

    pressTwice('a', true)
    act(() => {
      jest.runOnlyPendingTimers()
    })
    expect(double).toHaveBeenCalledTimes(2)
    expect(double).toHaveBeenLastCalledWith(true)
    expect(single).toHaveBeenCalledTimes(1)
  } finally {
    jest.useRealTimers()
  }
})

test('typing and an interrupted sequence leave shortcuts inactive', () => {
  const open = jest.spyOn(window, 'open').mockReturnValue(null)
  const navigate = jest.fn()
  render(
    <>
      <AdminShortcuts navigate={navigate} />
      <input aria-label="Search" />
    </>,
  )

  const field = screen.getByRole('textbox')
  fireEvent.keyDown(field, { key: 'w' })
  fireEvent.keyDown(field, { key: 'w' })
  fireEvent.keyDown(window, { key: 'w' })
  fireEvent.keyDown(window, { key: 'x' })
  fireEvent.keyDown(window, { key: 'w' })
  expect(open).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
})

test('WW navigates through the admin guard and Shift+WW opens a new tab with single keys disabled', () => {
  const open = jest.spyOn(window, 'open').mockReturnValue(null)
  const navigate = jest.fn()
  window.localStorage.setItem('character-shortcuts', 'off')
  try {
    render(<AdminShortcuts navigate={navigate} />)
    pressTwice('w')
    expect(navigate).toHaveBeenCalledWith('/')
    expect(open).not.toHaveBeenCalled()

    pressTwice('w', true)
    expect(open).toHaveBeenCalledWith('/', '_blank', 'noopener')
    expect(navigate).toHaveBeenCalledTimes(1)
  } finally {
    window.localStorage.removeItem('character-shortcuts')
  }
})

test('DD waits for draft availability and delegates admin navigation to its guard', async () => {
  const navigate = jest.fn()
  const empty = { status: 204 }
  const drafts = { status: 200, text: () => Promise.resolve('/cs/hiky#draft-hikes') }
  const fetchDrafts = jest.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce(drafts)
  const originalFetch = globalThis.fetch
  globalThis.fetch = fetchDrafts
  window.localStorage.setItem('character-shortcuts', 'off')
  try {
    render(<AdminShortcuts navigate={navigate} />)
    expect(fetchDrafts).not.toHaveBeenCalled()

    await act(async () => {
      pressTwice('d')
      await Promise.resolve()
    })
    expect(navigate).not.toHaveBeenCalled()
    expect(fetchDrafts).toHaveBeenCalledTimes(1)

    pressTwice('d')
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/cs/hiky#draft-hikes')
    })
    expect(fetchDrafts).toHaveBeenCalledWith('/api/admin/draftDestination', expect.anything())
  } finally {
    window.localStorage.removeItem('character-shortcuts')
    globalThis.fetch = originalFetch
  }
})

test('DD forwards the active public language', async () => {
  const navigate = jest.fn()
  const originalFetch = globalThis.fetch
  const fetchDrafts = jest.fn().mockResolvedValue({
    status: 200,
    text: () => Promise.resolve('/sv/vandringar#draft-hikes'),
  })
  globalThis.fetch = fetchDrafts
  function Shortcut() {
    useDraftHikesShortcut('sv', navigate)
    return null
  }
  try {
    render(<Shortcut />)
    pressTwice('d')
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/sv/vandringar#draft-hikes')
    })
    expect(fetchDrafts).toHaveBeenCalledWith(
      '/api/admin/draftDestination?locale=sv',
      expect.anything(),
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Shift+DD opens a tab only after confirming that drafts exist', async () => {
  const open = jest.spyOn(window, 'open').mockReturnValue(null)
  const navigate = jest.fn()
  const originalFetch = globalThis.fetch
  const fetchDrafts = jest
    .fn()
    .mockResolvedValueOnce({ status: 204 })
    .mockResolvedValueOnce({
      status: 200,
      text: () => Promise.resolve('/cs/hiky#draft-hikes'),
    })

  globalThis.fetch = fetchDrafts
  try {
    render(<AdminShortcuts navigate={navigate} />)
    await act(async () => {
      pressTwice('d', true)
      await Promise.resolve()
    })
    expect(open).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()

    pressTwice('d', true)
    await waitFor(() => {
      expect(open).toHaveBeenCalledWith('/cs/hiky#draft-hikes', '_blank', 'noopener')
    })
    expect(navigate).not.toHaveBeenCalled()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Space DD checks the localized draft locations destination separately from DD', async () => {
  const navigate = jest.fn()
  const originalFetch = globalThis.fetch
  const fetchDrafts = jest.fn().mockResolvedValue({
    status: 200,
    text: () => Promise.resolve('/en/locations#draft-locations'),
  })
  globalThis.fetch = fetchDrafts
  function Shortcut() {
    useDraftHikesShortcut('en', navigate)
    return null
  }
  try {
    render(<Shortcut />)
    fireEvent.keyDown(window, { key: ' ' })
    pressTwice('d')
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/en/locations#draft-locations')
    })
    expect(fetchDrafts).toHaveBeenCalledWith(
      '/api/admin/draftDestination?locale=en&locations=1',
      expect.anything(),
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
