import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources, supportsTranslations } from '@/admin/resources'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { TranslationEditor } from '@/app/admin/ui/Translations'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))
jest.mock('@/app/admin/ui/Fields', () => ({ Fields: () => null }))
jest.mock('@/app/admin/ui/TranslationStatus', () => ({ TranslationStatus: () => null }))
jest.mock('@/app/admin/ui/TranslationCandidates', () => ({ TranslationCandidates: () => null }))

function HikeTranslations() {
  const [locales, setLocales] = useState(['cs'])
  const hike = resources[0]
  if (!supportsTranslations(hike)) {
    throw new Error('Hike translations are unavailable')
  }
  return (
    <EditorSections numbered initialSection="translations">
      <TranslationEditor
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
  fireEvent.click(await screen.findByRole('button', { name: messages.saveManualTranslation }))
  await waitFor(() => {
    expect(section).toHaveAccessibleDescription(messages.hikeWorkflow.ready)
  })
  expect(api).toHaveBeenLastCalledWith(
    'hikes/hike-id/translations/sv',
    'PUT',
    expect.objectContaining({ title: 'Forest walk' }),
  )
})
