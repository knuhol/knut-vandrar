import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { translationFixtures } from '../../support/managedTranslation'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { DraftOwner } from '@/app/admin/ui/PersistenceControls/PersistenceControls'
import type { Json } from '@/admin/resources'
import { AchievementsEditor } from '@/app/admin/ui/AchievementsEditor/AchievementsEditor'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { api, type ApiError } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({
  ApiError: jest.requireActual<{ ApiError: typeof ApiError }>('@/admin/client').ApiError,
  api: jest.fn(),
}))
const request = jest.mocked(api)
const source = {
  id: 'a1',
  hike_id: 'h1',
  icon: 'tent',
  sort_order: 0,
  title: 'First tent hike',
  description: 'Three nights',
  translation: { locale: 'en', review_status: 'source', is_outdated: false },
}

function editor(dirty = jest.fn(), owner: string | null = null) {
  render(
    <DraftOwner.Provider value={owner}>
      <EditorSections>
        <AdminConfirmation />
        <AchievementsEditor hikeId="h1" onDirtyChange={dirty} />
      </EditorSections>
    </DraftOwner.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: /^Achievements/ }))

  return dirty
}

beforeEach(() => {
  request.mockReset()
})

test('pending achievement reads never report an unchanged hike as unsaved', async () => {
  const page = Promise.withResolvers<Json>()
  request.mockReturnValue(page.promise)
  const dirty = editor()
  expect(request).toHaveBeenCalled()
  expect(dirty.mock.calls).toEqual([[false]])

  await act(async () => {
    page.resolve({ items: [source], total: 1 })
    await page.promise
  })
  await screen.findByRole('button', { name: source.title + ' tent' })
  expect(dirty).not.toHaveBeenCalledWith(true)

  const title = screen.getByRole('textbox', {
    name: messages.achievementTitle + ' · ' + messages.galleryLanguages.en,
  })
  fireEvent.change(title, { target: { value: 'Edited title' } })
  expect(dirty).toHaveBeenLastCalledWith(true)
  fireEvent.change(title, { target: { value: source.title } })
  expect(dirty).toHaveBeenLastCalledWith(false)
})

test('saves edited source and target fields within the achievement scope', async () => {
  let acknowledged = source
  let savedTarget: string | null = null
  request.mockImplementation((path, method, value): Promise<Json> => {
    if (path === 'translations/normalize') {
      return Promise.resolve(
        (value as { value: string }[]).map(({ value }) => ({ value, empty: false, changed: true })),
      )
    }
    if (path.startsWith('translations/fields/achievement/')) {
      const field = path.split('/')[3]
      return Promise.resolve(
        translationFixtures(
          source.id,
          'achievement.' + field,
          field === 'title' ? acknowledged.title : acknowledged.description,
          savedTarget,
        ),
      )
    }
    if (!method || method === 'GET') {
      return Promise.resolve({ items: [source], total: 1 })
    }
    const body = value as {
      changes: { path: string[]; value: Json }[]
      translation_changes: { text: string }[]
    }
    const title = body.changes.find((edit) => edit.path.at(-1) === 'title')?.value
    const description = body.changes.find((edit) => edit.path.at(-1) === 'description')?.value
    acknowledged = {
      ...source,
      title: typeof title === 'string' ? title : source.title,
      description: typeof description === 'string' ? description : source.description,
    }
    savedTarget = body.translation_changes[0]?.text ?? null

    return Promise.resolve({
      ...acknowledged,
      section_translations: translationFixtures(
        source.id,
        'achievement.title',
        acknowledged.title,
        savedTarget,
      ),
    })
  })
  const dirty = editor()
  await screen.findByRole('button', { name: source.title + ' tent' })
  fireEvent.change(
    screen.getByRole('textbox', {
      name: messages.achievementTitle + ' · ' + messages.galleryLanguages.en,
    }),
    {
      target: { value: 'First journey' },
    },
  )
  expect(screen.getByRole('textbox', { name: 'Title · Czech' })).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Title · Swedish' })).toHaveValue('')
  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: 'Title · Swedish' })).toBeEnabled()
  })
  fireEvent.change(screen.getByRole('textbox', { name: 'Title · Swedish' }), {
    target: { value: 'Första vandringen' },
  })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.achievementTextField }))
  fireEvent.click(screen.getByRole('option', { name: messages.achievementDescription }))
  fireEvent.change(
    screen.getByRole('textbox', {
      name: messages.achievementDescription + ' · ' + messages.galleryLanguages.en,
    }),
    {
      target: { value: 'Revised description' },
    },
  )
  await waitFor(() => {
    expect(dirty).toHaveBeenLastCalledWith(true)
  })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveAchievement }))
  await screen.findByText(messages.persistence.saved)
  expect(request).toHaveBeenCalledWith('achievements/a1', 'PATCH', {
    changes: [
      { path: ['english', 'title'], before: 'First tent hike', value: 'First journey' },
      { path: ['english', 'description'], before: 'Three nights', value: 'Revised description' },
    ],
    translation_changes: [
      expect.objectContaining({
        field_type: 'achievement.title',
        text: 'Första vandringen',
        source_fingerprint: 'hash:First tent hike',
      }),
    ],
  })
  expect(
    request.mock.calls.some(
      ([path]) => path.includes('requeue') || path.includes('/translations/cs'),
    ),
  ).toBe(false)
  await waitFor(() => {
    expect(dirty).toHaveBeenLastCalledWith(false)
  })
})

test('creation retry after a translation failure does not create duplicate achievements', async () => {
  let fail = true
  request.mockImplementation((path, method, body): Promise<Json> => {
    if (path === 'translations/normalize') {
      return Promise.resolve(
        (body as { value: string }[]).map(({ value }) => ({ value, empty: false, changed: true })),
      )
    }
    if (path.startsWith('translations/fields/achievement/')) {
      return Promise.resolve(
        translationFixtures(source.id, 'achievement.title', 'New title', 'Svenska'),
      )
    }
    if (!method || method === 'GET') {
      return Promise.resolve({ items: [], total: 0 })
    }
    if (fail) {
      fail = false
      return Promise.reject(new Error('Translation failed'))
    }

    return Promise.resolve({
      ...source,
      title: 'New title',
      description: null,
      icon: 'backpack',
      section_translations: translationFixtures(
        source.id,
        'achievement.title',
        'New title',
        'Svenska',
      ),
    })
  })
  editor()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: messages.addAchievement })).toBeEnabled()
  })
  fireEvent.click(screen.getByRole('button', { name: messages.addAchievement }))
  fireEvent.change(
    screen.getByRole('textbox', {
      name: messages.achievementTitle + ' · ' + messages.galleryLanguages.en,
    }),
    {
      target: { value: 'New title' },
    },
  )
  expect(screen.getByRole('textbox', { name: 'Title · Czech' })).toBeVisible()
  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: 'Title · Swedish' })).toBeEnabled()
  })
  fireEvent.change(screen.getByRole('textbox', { name: 'Title · Swedish' }), {
    target: { value: 'Svenska' },
  })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveAchievement }))
  await screen.findByText('Translation failed')
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveAchievement }))
  await waitFor(() => {
    expect(screen.queryByText('Translation failed')).not.toBeInTheDocument()
  })
  await waitFor(() => {
    expect(screen.getByRole('button', { name: messages.addAchievement })).toBeEnabled()
  })
  const creates = request.mock.calls.filter(
    ([path, method]) => path.startsWith('achievements?') && method === 'POST',
  )
  expect(creates).toHaveLength(2)
  expect(creates[0]).toEqual(creates[1])
  expect(creates[1][2]).toMatchObject({
    translation_changes: [expect.objectContaining({ locale: 'sv', text: 'Svenska' })],
  })
})

test('deletion requires confirmation and removes the achievement inline', async () => {
  request.mockImplementation((_path, method): Promise<Json> =>
    Promise.resolve(method && method !== 'GET' ? null : { items: [source], total: 1 }),
  )
  editor()
  await screen.findByRole('button', { name: source.title + ' tent' })
  fireEvent.click(screen.getByRole('button', { name: messages.hikeEditor.deleteAchievement }))
  expect(await screen.findByRole('dialog')).toHaveTextContent(
    messages.achievementDeleteConfirmation.replace('{name}', source.title),
  )
  expect(screen.getByRole('button', { name: messages.cancel })).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Delete achievement' }))
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: source.title + ' tent' })).not.toBeInTheDocument()
  })
  expect(request).toHaveBeenCalledWith('achievements/a1', 'DELETE')
})

test('draft achievements acknowledge each row independently and retain newer typing', async () => {
  const pending = Promise.withResolvers<Json>()
  request.mockImplementation((path, method) => {
    if (method && method !== 'GET') {
      if (path.includes('a1?')) {
        return pending.promise
      }

      return Promise.resolve({ ...source, id: 'a2', title: 'Second edit' })
    }

    return Promise.resolve({ items: [source, { ...source, id: 'a2', title: 'Second' }], total: 2 })
  })
  const dirty = editor(jest.fn(), 'h1')
  const switchTo = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name: new RegExp(name + ' tent') }))
  await screen.findByRole('button', { name: source.title + ' tent' })
  const first = screen.getByRole('textbox', {
    name: messages.achievementTitle + ' · ' + messages.galleryLanguages.en,
  })
  fireEvent.change(first, { target: { value: 'First edit' } })
  switchTo('Second')
  const second = screen.getByRole('textbox', {
    name: messages.achievementTitle + ' · ' + messages.galleryLanguages.en,
  })
  fireEvent.change(second, { target: { value: 'Second edit' } })
  await waitFor(
    () => {
      expect(request).toHaveBeenCalledWith(
        'achievements/a1?draft_owner=h1',
        'PATCH',
        expect.anything(),
      )
    },
    { timeout: 2500 },
  )
  await screen.findByRole('button', { name: 'Second edit tent' })
  expect(dirty).toHaveBeenLastCalledWith(true)
  switchTo(source.title)
  act(() => {
    first.focus()
  })
  fireEvent.change(first, { target: { value: 'Further typing' } })
  await act(async () => {
    pending.resolve({ ...source, title: 'First edit' })
    await pending.promise
  })
  expect(first).toHaveValue('Further typing')
  expect(first).toHaveFocus()
  expect(dirty).toHaveBeenLastCalledWith(true)
})

test('a new draft achievement waits for an English title before its first write', async () => {
  request.mockImplementation((_path, method) =>
    Promise.resolve(method && method !== 'GET' ? source : { items: [], total: 0 }),
  )
  editor(jest.fn(), 'h1')
  const add = screen.getByRole('button', { name: messages.addAchievement })
  await waitFor(() => {
    expect(add).toBeEnabled()
  })
  fireEvent.click(add)
  expect(add).toBeDisabled()
  expect(screen.getByText(messages.persistence.unpersisted)).toBeVisible()
  expect(screen.getByText(messages.persistence.finishNew)).toBeVisible()
  expect(screen.getByText(messages.persistence.waitTitle)).toBeVisible()
  jest.useFakeTimers()
  try {
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(request.mock.calls.filter(([, method]) => method && method !== 'GET')).toHaveLength(0)
    fireEvent.change(
      screen.getByRole('textbox', {
        name: messages.achievementTitle + ' · ' + messages.galleryLanguages.en,
      }),
      {
        target: { value: source.title },
      },
    )
    await act(() => jest.advanceTimersByTimeAsync(800))
    expect(
      request.mock.calls.filter(
        ([path, method]) => path.startsWith('achievements?') && method === 'POST',
      ),
    ).toHaveLength(1)
  } finally {
    jest.useRealTimers()
  }
})
