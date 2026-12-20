import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { ResourceEditor } from '@/app/admin/ui/ResourceEditor/ResourceEditor'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources } from '@/admin/resources'

jest.mock('@/admin/client')
jest.mock('@/app/admin/ui/HikeWorkspace/HikeNavigation', () => ({ HikeNavigation: () => null }))
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

test.each([
  ['Bergslagsleden', 'Bergslagsleden'],
  [null, messages.field.untitled],
])('hike deletion requires the displayed name for a saved title of %s', async (title, name) => {
  const request = jest.mocked(api).mockImplementation((path, method) => {
    if (method === 'DELETE') {
      return Promise.reject(new Error('Deletion test response'))
    }
    if (path === 'hikes/hike?locale=cs') {
      return Promise.resolve({ status: 'ongoing', source_title: title, published: false })
    }

    return Promise.resolve([])
  })
  render(
    <>
      <AdminConfirmation />
      <ResourceEditor resource={resources[0]} recordId="hike" onDirtyChange={jest.fn()} />
    </>,
  )

  await screen.findByRole('heading', { name })
  fireEvent.click(screen.getByRole('button', { name: 'Delete hike' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Delete hike?' }))
  const input = dialog.getByRole('textbox', { name: messages.field.confirmHikeName })
  const confirm = dialog.getByRole('button', { name: 'Delete hike' })
  expect(confirm).toBeDisabled()
  fireEvent.change(input, { target: { value: name.toLowerCase() } })
  expect(confirm).toBeDisabled()
  fireEvent.change(input, { target: { value: name } })
  expect(confirm).toBeEnabled()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(request.mock.calls.some(([, method]) => method === 'DELETE')).toBe(false)
  fireEvent.click(confirm)
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith('hikes/hike', 'DELETE')
  })
  await screen.findByText('Deletion test response')
})
