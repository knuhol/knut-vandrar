import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api, type ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import type { Json } from '@/admin/resources'
import { TrackCollections } from '@/app/admin/ui/TrackCollections/TrackCollections'
import { useAdminNavigate } from '@/app/admin/ui/useAdminNavigate'

jest.mock('@/admin/client', () => ({
  ...jest.requireActual<{ ApiError: typeof ApiError }>('@/admin/client'),
  api: jest.fn(),
}))
jest.mock('@/admin/confirm', () => ({ confirmAdmin: jest.fn() }))
jest.mock('@/app/admin/ui/useAdminNavigate', () => ({ useAdminNavigate: jest.fn() }))

test('a delayed route-template deletion reports only page feedback and retains metadata on failure', async () => {
  const name = 'Bergslagsleden'
  const id = 'a0000000-0000-4000-8000-000000000001'
  const navigate = jest.fn()
  jest.mocked(useAdminNavigate).mockReturnValue(navigate)
  jest.mocked(confirmAdmin).mockResolvedValue(true)
  let rejectDelete: ((error: Error) => void) | undefined
  let acknowledgeDelete: ((result: Json) => void) | undefined
  jest.mocked(api).mockImplementation((path, method) => {
    if (method === 'DELETE') {
      return new Promise<Json>((resolve, reject) => {
        acknowledgeDelete = resolve
        rejectDelete = reject
      })
    }
    if (path === 'track-collections/' + id) {
      return Promise.resolve({
        id,
        name,
        can_delete: true,
        can_edit_structure: true,
        stages: [],
      })
    }

    return Promise.resolve({ items: [] })
  })
  const { container } = render(<TrackCollections selection={{ id }} onDirtyChange={jest.fn()} />)
  const remove = await screen.findByRole('button', {
    name: messages.trackCollections.deleteCollection,
  })
  const sectionFooter = container.querySelector('[data-editor-section-footer]')
  const templateName = screen.getByRole('textbox', { name: messages.trackCollections.templateName })
  fireEvent.click(remove)
  await screen.findByRole('progressbar', { name: messages.persistence.deleting })
  expect(screen.getAllByRole('progressbar')).toHaveLength(1)
  expect(sectionFooter).toHaveAttribute('data-persistence', 'saved')
  expect(screen.queryByText(messages.persistence.waitOperation)).not.toBeInTheDocument()
  expect(templateName).toBeDisabled()
  act(() => {
    rejectDelete?.(new Error('Deletion failed temporarily'))
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('Deletion failed temporarily')
  expect(templateName).toHaveValue(name)
  expect(templateName).toBeEnabled()
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()

  fireEvent.click(remove)
  await screen.findByRole('progressbar', { name: messages.persistence.deleting })
  act(() => {
    acknowledgeDelete?.(null)
  })
  await waitFor(() => {
    expect(navigate).toHaveBeenCalledWith('/admin/track-collections', { persisted: true })
  })
})
