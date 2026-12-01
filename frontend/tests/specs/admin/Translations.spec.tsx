import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources, supportsTranslations } from '@/admin/resources'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { TranslationEditor } from '@/app/admin/ui/Translations'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))
jest.mock('@/app/admin/ui/Fields', () => ({
  Fields: ({
    value,
    onChange,
  }: {
    value: string | { title: string }
    onChange: (value: string | { title: string }) => void
  }) => (
    <input
      aria-label="Translated title"
      value={typeof value === 'string' ? value : value.title}
      onChange={(event) => {
        onChange(
          typeof value === 'string' ? event.target.value : { ...value, title: event.target.value },
        )
      }}
    />
  ),
}))
jest.mock('@/app/admin/ui/TranslationStatus', () => ({
  TranslationStatus: () => null,
  TranslationMetadata: () => null,
}))
jest.mock('@/app/admin/ui/TranslationCandidates', () => ({ TranslationCandidates: () => null }))

function HikeTranslations({ blocked = false }: { blocked?: boolean }) {
  const [locales, setLocales] = useState(['cs'])
  const hike = resources[0]
  if (!supportsTranslations(hike)) {
    throw new Error('Hike translations are unavailable')
  }
  return (
    <EditorSections numbered initialSection="translations">
      <TranslationEditor
        blocked={blocked}
        resource={hike}
        id="hike-id"
        source={{ title: 'Forest walk' }}
        sectionId="translations"
        hikeLocales={locales}
        onHikeLocaleSaved={(locale) => {
          setLocales([...locales, locale])
        }}
      />
    </EditorSections>
  )
}

test('a saved translation counts as ready using the generated slug from the API', async () => {
  jest
    .mocked(api)
    .mockResolvedValueOnce({ translation: { locale: 'en', title: 'Forest walk' } })
    .mockResolvedValueOnce({ locale: 'sv', title: 'Forest walk', slug: 'forest-walk' })

  render(<HikeTranslations />)
  const section = screen.getByRole('button', { name: messages.translations })
  expect(section).toHaveAccessibleDescription(messages.hikeWorkflow.incomplete)
  fireEvent.click(screen.getByRole('button', { name: messages.loadTranslation }))
  expect(await screen.findByText(messages.persistence.unpersisted)).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: messages.saveManualTranslation }))
  expect(await screen.findByText(messages.persistence.saved)).toBeVisible()
  await waitFor(() => {
    expect(section).toHaveAccessibleDescription(messages.hikeWorkflow.ready)
  })
  expect(api).toHaveBeenLastCalledWith('hikes/hike-id/translations/sv', 'PATCH', {
    changes: [
      { path: ['title'], before: null, value: 'Forest walk' },
      { path: ['summary_markdown'], before: null, value: '' },
    ],
  })
})

test('loading is scoped to the selected language and source changes preserve translation edits', async () => {
  const response = Promise.withResolvers<{ translation: { locale: string; title: string } }>()
  jest.mocked(api).mockReturnValueOnce(response.promise)
  const { rerender } = render(<HikeTranslations />)
  fireEvent.click(screen.getByRole('button', { name: messages.loadTranslation }))
  expect(
    screen.getByText(messages.persistence.loadingLocale.replace('{language}', messages.swedish)),
  ).toBeVisible()
  expect(
    screen.queryByText(messages.persistence.loadingLocale.replace('{language}', messages.czech)),
  ).not.toBeInTheDocument()
  response.resolve({ translation: { locale: 'sv', title: 'Vandring' } })
  const input = await screen.findByRole('textbox', { name: 'Translated title' })
  fireEvent.change(input, { target: { value: 'Ny titel' } })
  rerender(<HikeTranslations blocked />)
  expect(input).toBeDisabled()
  expect(input).toHaveValue('Ny titel')
  expect(screen.getAllByText(messages.persistence.sourceFirst)[0]).toBeVisible()
  rerender(<HikeTranslations />)
  expect(input).toBeEnabled()
  expect(input).toHaveValue('Ny titel')
})

test('a contextual title edit sends only the changed field for the selected language', async () => {
  const resource = resources[0]
  if (!supportsTranslations(resource)) {
    throw new Error('Missing hike translation schema')
  }
  const original = {
    locale: 'cs',
    title: 'Výprava',
    slug: 'vyprava',
    summary_markdown: 'Shrnutí',
    description_markdown: 'Článek',
    review_status: 'manual',
  }
  jest
    .mocked(api)
    .mockResolvedValueOnce({ translation: original })
    .mockResolvedValueOnce({ ...original, title: 'Letní výprava' })
  render(
    <TranslationEditor
      id="hike-id"
      contextField="title"
      fixedLocale="cs"
      source={{ title: 'Expedition' }}
      resource={resource}
    />,
  )
  const title = await screen.findByRole('textbox', { name: 'Translated title' })
  expect(title).toHaveValue(original.title)
  fireEvent.change(title, { target: { value: 'Letní výprava' } })
  fireEvent.click(screen.getByRole('button', { name: messages.saveManualTranslation }))
  await waitFor(() => {
    expect(api).toHaveBeenLastCalledWith('hikes/hike-id/translations/cs', 'PATCH', {
      changes: [{ path: ['title'], before: original.title, value: 'Letní výprava' }],
    })
  })
})
