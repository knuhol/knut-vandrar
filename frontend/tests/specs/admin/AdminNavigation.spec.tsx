import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useCallback, useRef } from 'react'
import Link from 'next/link'

import { useAdminNavigation } from '@/app/admin/ui/useAdminNavigation'
import { confirmAdmin } from '@/admin/confirm'

jest.mock('@/admin/confirm', () => ({ confirmAdmin: jest.fn() }))

function Editor() {
  const dirty = useRef(false)
  const isDirty = useCallback(() => dirty.current, [])
  const clearDirty = useCallback(() => {
    dirty.current = false
  }, [])
  const { navigate } = useAdminNavigation(isDirty, clearDirty, (href, options) => {
    window.history[options?.replace ? 'replaceState' : 'pushState'](null, '', href)
  })

  return (
    <>
      <Link prefetch={false} href="/admin/tags">
        Tags
      </Link>
      <Link prefetch={false} href="/admin/tags/example">
        Edit tag
      </Link>
      <button
        onClick={() => {
          dirty.current = true
        }}
      >
        Edit translation
      </button>
      <button
        onClick={() => {
          navigate('/admin/tags/groups/new')
        }}
      >
        Open group
      </button>
      <button
        onClick={() => {
          navigate('/admin/tags/new', { persisted: true })
        }}
      >
        After save
      </button>
      <a href="#details">Details</a>
    </>
  )
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/locations')
  jest.mocked(confirmAdmin).mockReset()
})

test('fallback preserves the editor and history after a canceled traversal or programmatic action', async () => {
  const confirmation = jest.mocked(confirmAdmin).mockResolvedValue(false)
  render(<Editor />)
  fireEvent.click(screen.getByText('Tags'))
  await waitFor(() => {
    expect(window.location.pathname).toBe('/admin/tags')
  })
  fireEvent.click(screen.getByText('Edit tag'))
  await waitFor(() => {
    expect(window.location.pathname).toBe('/admin/tags/example')
  })
  fireEvent.click(screen.getByText('Edit translation'))
  fireEvent.click(screen.getByText('Details'))
  expect(window.location.hash).toBe('#details')
  expect(confirmation).not.toHaveBeenCalled()

  act(() => {
    window.history.go(-2)
  })
  await waitFor(() => {
    expect(confirmation).toHaveBeenCalledTimes(1)
  })
  expect(window.location.pathname + window.location.hash).toBe('/admin/tags/example#details')

  fireEvent.click(screen.getByText('Open group'))
  await waitFor(() => {
    expect(confirmation).toHaveBeenCalledTimes(2)
  })
  expect(window.location.pathname + window.location.hash).toBe('/admin/tags/example#details')

  const unload = new Event('beforeunload', { cancelable: true })
  expect(window.dispatchEvent(unload)).toBe(false)
  confirmation.mockResolvedValueOnce(true)
  act(() => {
    window.history.go(-2)
  })
  await waitFor(() => {
    expect(window.location.pathname).toBe('/admin/tags')
  })
  fireEvent.click(screen.getByText('Edit translation'))
  act(() => {
    window.history.forward()
  })
  await waitFor(() => {
    expect(confirmation).toHaveBeenCalledTimes(4)
  })
  expect(window.location.pathname).toBe('/admin/tags')
  fireEvent.click(screen.getByText('After save'))
  expect(window.location.pathname).toBe('/admin/tags/new')
  expect(confirmation).toHaveBeenCalledTimes(4)
})
