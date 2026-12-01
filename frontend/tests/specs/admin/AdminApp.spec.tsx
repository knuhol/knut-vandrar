import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { AdminApp } from '@/app/admin/ui/AdminApp'
import { adminDestinations, adminRoute } from '@/admin/routes'
import { resources, type Json } from '@/admin/resources'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@refinedev/core', () => ({
  Refine: ({ children }: { children: ReactNode }) => <>{children}</>,
  useInfiniteList: () => ({
    query: {
      data: {
        pages: [
          { data: [{ id: 'hike-id', title: 'Muddus', published: false, relations: [] }], total: 1 },
        ],
      },
    },
  }),
  useList: () => ({
    result: {
      data: [{ id: 'hike-id', title: 'Muddus', published: false, relations: [] }],
      total: 1,
    },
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
    render(
      <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
    )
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
  render(
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
  )
  const section = await screen.findByRole('button', { name: messages.editor.cover })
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
    render(
      <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
    )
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

test('Hikes exposes a stable link to each editor and every admin workspace', () => {
  render(<AdminApp route={{ workspace: 'resource', resource: resources[0] }} />)
  expect(screen.getByRole('link', { name: 'Muddus' })).toHaveAttribute(
    'href',
    '/admin/hikes/hike-id',
  )
  expect(screen.getByRole('link', { name: messages.create })).toHaveAttribute(
    'href',
    '/admin/hikes/new',
  )
  expect(screen.getByRole('link', { name: 'Hikes' })).toHaveAttribute('aria-current', 'location')
  for (const resource of adminDestinations) {
    expect(screen.getByRole('link', { name: resource.label })).toHaveAttribute(
      'href',
      '/admin/' + resource.name,
    )
  }
  expect(screen.getByRole('link', { name: messages.mapshareSettings })).toHaveAttribute(
    'href',
    '/admin/settings',
  )
})

test('failed settings saves retain the input and keep the navigation warning until retry succeeds', async () => {
  const request = jest.mocked(api)
  request.mockResolvedValueOnce({ active: false, password: '', tracking_interval_minutes: 10 })
  request.mockRejectedValueOnce(new Error('Offline'))
  request.mockResolvedValueOnce({})
  render(<AdminApp route={{ workspace: 'settings' }} />)
  const interval = await screen.findByRole('spinbutton')
  fireEvent.change(interval, { target: { value: '15' } })
  fireEvent.click(screen.getByRole('button', { name: messages.saveMapshareSettings }))
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.mapsharePasswordError)
  expect(interval).toHaveValue(15)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: messages.saveMapshareSettings }))
  await screen.findByText(messages.mapsharePasswordSaved)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
})

test.each([true, false])(
  'opens the requested track record directly (review %s)',
  async (review) => {
    const id = 'record-id'
    jest.mocked(api).mockResolvedValue({ id, name: 'Kungsleden', stages: [] })
    render(<AdminApp route={{ workspace: 'track-collections', selection: { id, review } }} />)
    expect(await screen.findByDisplayValue('Kungsleden')).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      review ? 'track-collections/reviews/record-id' : 'track-collections/record-id',
      'GET',
      undefined,
      expect.any(AbortSignal),
    )
    expect(screen.getByRole('heading', { name: messages.editor.entityDetails })).toBeInTheDocument()
  },
)

test('a same-template route refresh retains the selected draft and a different template starts clean', async () => {
  const request = jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve<Json>(
        path.startsWith('admin-listings')
          ? { items: [] }
          : { id: path.split('/').at(-1) ?? '', name: path, stages: [] },
      ),
    )
  const template = (id: string) => (
    <AdminApp route={{ workspace: 'track-collections', selection: { id, review: false } }} />
  )
  const { rerender } = render(template('one'))
  const name = await screen.findByDisplayValue('track-collections/one')
  name.focus()
  fireEvent.change(name, { target: { value: 'Local revision' } })
  rerender(template('one'))
  expect(name).toHaveFocus()
  expect(name).toHaveValue('Local revision')
  expect(request.mock.calls.filter(([path]) => path === 'track-collections/one')).toHaveLength(1)
  rerender(template('two'))
  expect(name).not.toBeInTheDocument()
  await screen.findByDisplayValue('track-collections/two')
})

test('old child directories choose a hike and child bookmarks address a single record', () => {
  for (const child of ['photos', 'achievements']) {
    expect(adminDestinations.map((item) => item.name)).not.toContain(child)
    expect(adminRoute([child])).toEqual({ workspace: 'choose-hike', child })
    expect(adminRoute([child, 'record'])).toMatchObject({
      workspace: 'resource',
      recordId: 'record',
    })
    expect(adminRoute(['hikes', 'owner', child, 'record'])).toMatchObject({
      workspace: 'resource',
      hikeId: 'owner',
      recordId: 'record',
      resource: { name: child },
    })
  }
})
