import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { AdminApp } from '@/app/admin/ui/AdminApp'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@refinedev/core', () => ({
  Refine: ({ children }: { children: ReactNode }) => <>{children}</>,
  useList: () => ({
    result: { data: [{ id: 'hike-id', title: 'Muddus', published: false }], total: 1 },
    query: { refetch: jest.fn() },
  }),
}))
jest.mock('@/admin/client', () => ({ api: jest.fn(), dataProvider: {} }))
jest.mock('@/app/admin/ui/Fields', () => ({ Fields: () => <div>Fields</div> }))
jest.mock('@/app/admin/ui/GalleryEditor', () => ({ GalleryEditor: () => <div>Photo editor</div> }))
jest.mock('@/app/admin/ui/AchievementsEditor', () => ({
  AchievementsEditor: () => <div>Achievement editor</div>,
}))
jest.mock('@/app/admin/ui/Translations', () => ({
  TranslationEditor: () => null,
  TranslationRequest: () => null,
}))
jest.mock('@/app/admin/ui/ImagePreview', () => ({
  ImagePreview: ({ src, onError }: { src: string; onError: () => void }) => (
    <button type="button" data-src={src} onClick={onError}>
      Simulate preview failure
    </button>
  ),
}))

test('opening a hike loads the photo and achievement editors without React errors', async () => {
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(
        path === 'hikes/hike-id?locale=en'
          ? { id: 'hike-id', status: 'planned', published: false, english: { title: 'Muddus' } }
          : [],
      ),
    )
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    render(<AdminApp />)
    expect(screen.getByText(messages.draft)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: messages.edit.trim() }))
    await screen.findByText('Photo editor')
    expect(screen.getByText(messages.draft)).toBeInTheDocument()
    expect(screen.getByText('Achievement editor')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  } finally {
    error.mockRestore()
  }
})

test('an attached cover stays present if its admin preview fails', async () => {
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(
        path === 'hikes/hike-id?locale=en'
          ? { id: 'hike-id', status: 'planned', cover_image_url: '/api/hikes/hike-id/cover-image' }
          : [],
      ),
    )
  render(<AdminApp />)
  fireEvent.click(screen.getByRole('button', { name: messages.edit.trim() }))
  const section = await screen.findByRole('button', { name: messages.image })
  expect(section).toHaveAccessibleDescription(
    expect.stringContaining(messages.hikeWorkflow.coverAvailable),
  )
  fireEvent.click(section)
  const preview = screen.getByRole('button', { name: 'Simulate preview failure' })
  expect(preview).toHaveAttribute('data-src', expect.stringContaining('/cover-image?preview='))
  fireEvent.click(preview)
  fireEvent.click(section)
  expect(section).toHaveAccessibleDescription(
    expect.stringContaining(messages.hikeWorkflow.coverAvailable),
  )
})

test('publishing a hike draft requires confirmation', async () => {
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(
        path === 'hikes/hike-id?locale=en'
          ? { id: 'hike-id', status: 'planned', published: false }
          : [],
      ),
    )
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    render(<AdminApp />)
    fireEvent.click(screen.getByRole('button', { name: messages.edit.trim() }))
    fireEvent.click(await screen.findByRole('button', { name: messages.hikeWorkflow.publish }))
    const publish = screen.getByRole('button', { name: messages.hikeImport.publish })
    fireEvent.click(publish)
    expect(confirm).toHaveBeenCalledWith(messages.hikeWorkflow.confirmPublish)
    expect(api).not.toHaveBeenCalledWith('hike-imports/hike-id/publish', 'POST')
    fireEvent.click(publish)
    expect(api).toHaveBeenCalledWith('hike-imports/hike-id/publish', 'POST')
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: messages.hikeWorkflow.publish }),
      ).not.toBeInTheDocument()
    })
  } finally {
    confirm.mockRestore()
  }
})
