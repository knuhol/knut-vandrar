import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { api, ApiError } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { geographicLabelResource, resources, supportsTranslations } from '@/admin/resources'
import { AdminTheme } from '@/app/admin/ui/AdminTheme'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { TranslationEditor } from '@/app/admin/ui/Translations'

jest.mock('@/admin/client', () => ({
  ApiError: jest.requireActual<{ ApiError: typeof ApiError }>('@/admin/client').ApiError,
  api: jest.fn(),
}))
jest.mock('@/app/admin/ui/Fields', () => ({
  Fields: ({
    value,
    onChange,
    label,
  }: {
    value: string | null | Record<string, string>
    label: string
    onChange: (next: string | Record<string, string>) => void
  }) => {
    const object = value !== null && typeof value === 'object'
    const key = object && 'geographic_label' in value ? 'geographic_label' : 'title'
    return (
      <input
        aria-label={
          object
            ? key === 'title'
              ? 'Translated title'
              : 'Geographic label'
            : label === 'title'
              ? 'Translated title'
              : label
        }
        value={(object ? value[key] : value) ?? ''}
        onChange={(event) => {
          onChange(object ? { ...value, [key]: event.target.value } : event.target.value)
        }}
      />
    )
  },
}))
jest.mock('@/app/admin/ui/TranslationStatus', () => ({
  TranslationStatus: () => null,
  TranslationMetadata: () => null,
}))
jest.mock('@/app/admin/ui/TranslationCandidates', () => ({ TranslationCandidates: () => null }))

function HikeTranslations({
  blocked = false,
  publicationIssues,
}: {
  blocked?: boolean
  publicationIssues?: { path: string[]; message: string }[]
}) {
  const [locales, setLocales] = useState(['cs'])
  const hike = resources[0]
  if (!supportsTranslations(hike)) {
    throw new Error('Hike translations are unavailable')
  }
  return (
    <EditorSections numbered initialSection="translations">
      <TranslationEditor
        blocked={blocked}
        publicationIssues={publicationIssues}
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

test('Load translation and Save use the same section action size and casing', async () => {
  const resource = resources[0]
  if (!supportsTranslations(resource)) {
    throw new Error('Missing hike translation schema')
  }
  jest.mocked(api).mockResolvedValueOnce({ translation: { locale: 'sv', title: 'Vandring' } })
  render(
    <AdminTheme>
      <EditorSections numbered initialSection="translations">
        <TranslationEditor
          inline
          sectionId="translations"
          resource={resource}
          id="hike-id"
          source={{ title: 'Walk' }}
        />
      </EditorSections>
    </AdminTheme>,
  )
  const load = screen.getByRole('button', { name: messages.loadTranslation })
  const loadStyle = getComputedStyle(load)
  expect(loadStyle.textTransform).toBe('none')
  expect(loadStyle.minHeight).toBe('var(--admin-touch-target)')
  fireEvent.click(load)
  const save = await screen.findByRole('button', { name: messages.saveManualTranslation })
  expect(getComputedStyle(save).minHeight).toBe(loadStyle.minHeight)
  expect(getComputedStyle(save).textTransform).toBe(loadStyle.textTransform)
})

test('a saved translation counts as ready using the generated slug from the API', async () => {
  jest
    .mocked(api)
    .mockResolvedValueOnce({ translation: { locale: 'en', title: 'Forest walk' } })
    .mockResolvedValueOnce({ locale: 'sv', title: 'Skogsvandring', slug: 'skogsvandring' })

  render(<HikeTranslations />)
  const section = screen.getByRole('button', { name: messages.translations })
  expect(section).toHaveAccessibleDescription(messages.hikeWorkflow.incomplete)
  fireEvent.click(screen.getByRole('button', { name: messages.loadTranslation }))
  expect(await screen.findByText(messages.persistence.unpersisted)).toBeVisible()
  const title = screen.getByRole('textbox', { name: 'Translated title' })
  expect(title).toHaveValue('')
  fireEvent.change(title, { target: { value: 'Skogsvandring' } })
  fireEvent.click(await screen.findByRole('button', { name: messages.saveManualTranslation }))
  expect(await screen.findByText(messages.persistence.saved)).toBeVisible()
  await waitFor(() => {
    expect(section).toHaveAccessibleDescription(messages.hikeWorkflow.ready)
  })
  expect(api).toHaveBeenLastCalledWith('hikes/hike-id/translations/sv', 'PATCH', {
    changes: [
      { path: ['title'], before: null, value: 'Skogsvandring' },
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

test('an edit within a locale sends only the changed field for the selected language', async () => {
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
    <TranslationEditor id="hike-id" inline source={{ title: 'Expedition' }} resource={resource} />,
  )
  fireEvent.click(screen.getByRole('radio', { name: messages.czech }))
  fireEvent.click(screen.getByRole('button', { name: messages.loadTranslation }))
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

test('the geolocation locales retain independent working copies and conditional saves', async () => {
  const apiMock = jest.mocked(api)
  apiMock.mockImplementation((path, method) => {
    const locale = path.endsWith('sv') ? 'sv' : 'cs'
    return Promise.resolve({
      geographic_label: method === 'PATCH' ? 'Norr' : locale === 'sv' ? 'Nord' : 'Sever',
      translation: { locale, review_status: 'manual' },
    })
  })
  render(
    <>
      {['sv', 'cs'].map((locale) => (
        <section aria-label={locale} key={locale}>
          <TranslationEditor
            fixedLocale={locale}
            id="hike-id"
            resource={geographicLabelResource}
            source={{ geographic_label: 'North' }}
          />
        </section>
      ))}
    </>,
  )
  const sv = within(screen.getByRole('region', { name: 'sv' })),
    cs = within(screen.getByRole('region', { name: 'cs' }))
  const swedish = await sv.findByRole('textbox'),
    czech = await cs.findByRole('textbox')
  expect(swedish).toHaveValue('Nord')
  expect(czech).toHaveValue('Sever')
  fireEvent.change(czech, { target: { value: 'Severní' } })
  fireEvent.change(swedish, { target: { value: 'Norr' } })
  fireEvent.click(sv.getByRole('button', { name: messages.saveManualTranslation }))
  await waitFor(() => {
    expect(apiMock).toHaveBeenCalledWith(
      'hike-geographic-labels/hike-id/translations/sv',
      'PATCH',
      { changes: [{ path: ['geographic_label'], before: 'Nord', value: 'Norr' }] },
    )
  })
  expect(czech).toHaveValue('Severní')
  expect(apiMock.mock.calls.filter(([, method]) => method === 'PATCH')).toHaveLength(1)
})

test('a missing geographic label leaves fallback source text out of the editable target', async () => {
  jest.mocked(api).mockResolvedValue({
    geographic_label: 'North',
    translation: { locale: 'en', review_status: 'source' },
  })
  const dirty = jest.fn()
  render(
    <TranslationEditor
      fixedLocale="sv"
      id="hike"
      resource={geographicLabelResource}
      source={{ geographic_label: 'North' }}
      onDirtyChange={dirty}
    />,
  )
  expect(await screen.findByRole('textbox')).toHaveValue('')
  expect(dirty).not.toHaveBeenCalledWith(true)
})

test.each(['fallback', '404'])('a missing hike translation opens blank (%s)', async (mode) => {
  const resource = resources[0]
  if (!supportsTranslations(resource)) {
    throw new Error('Missing hike translation schema')
  }
  jest.mocked(api).mockReset()
  if (mode === 'fallback') {
    jest.mocked(api).mockResolvedValueOnce({
      translation: {
        locale: 'en',
        title: 'Forest walk',
        tagline: 'An English tagline',
        summary_markdown: 'An English summary',
        description_markdown: 'An English article',
      },
    })
  } else {
    jest.mocked(api).mockRejectedValueOnce(new ApiError('Translation not found', 404))
  }
  const dirty = jest.fn()
  render(
    <TranslationEditor
      id="hike-id"
      inline
      onDirtyChange={dirty}
      source={{ title: 'Forest walk', tagline: 'An English tagline' }}
      resource={resource}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: messages.loadTranslation }))
  expect(await screen.findByRole('textbox', { name: 'Translated title' })).toHaveValue('')
  for (const field of screen.getAllByRole('textbox')) {
    expect(field).toHaveValue('')
  }
  expect(dirty).not.toHaveBeenCalledWith(true)
  expect(api).toHaveBeenCalledTimes(1)
})

test('a publication issue marks its translation language field and section', () => {
  render(
    <HikeTranslations
      publicationIssues={[{ path: ['translations', 'sv'], message: 'Swedish title is required' }]}
    />,
  )
  const swedish = screen.getByRole('radio', { name: messages.swedish })
  expect(swedish).toHaveAttribute('aria-invalid', 'true')
  expect(swedish).toHaveAccessibleDescription('Swedish title is required')
  expect(screen.getByRole('radio', { name: messages.czech })).not.toHaveAttribute('aria-invalid')
  expect(screen.getByRole('button', { name: messages.translations })).toHaveAccessibleDescription(
    messages.editor.validationError,
  )
})
