import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api } from '@/admin/client'
import { ManagedTranslationField } from '@/app/admin/ui/ManagedTranslationField'

jest.mock('@/admin/client')
const request = jest.mocked(api)
const field = 'hike.title'
const base = {
  field_type: field,
  owner_id: 'hike-1',
  label: 'Title',
  long: false,
  source: 'Hike',
  source_fingerprint: 'english',
  source_revision: 'source-revision',
  target_revision: null,
  availability: 'missing',
  freshness: null,
  protected: false,
  approved: false,
  provider: null,
  model: null,
  configuration_fingerprint: null,
  generated_at: null,
  missing_policy: 'required',
  configuration_id: null,
}

beforeEach(() => {
  request.mockReset()
  window.localStorage.clear()
  request.mockResolvedValue([
    { ...base, locale: 'sv' },
    { ...base, locale: 'cs' },
  ])
})

it('edits independent short text rows and saves through the target flag', async () => {
  render(
    <ManagedTranslationField
      field={field}
      id="hike-1"
      label="Title"
      long={false}
      sourceValue="Hike"
      editor={<input aria-label="Title · English" value="Hike" readOnly />}
    />,
  )
  const target = screen.getByRole('textbox', { name: /title · swedish/i })
  await waitFor(() => {
    expect(target).toBeEnabled()
  })
  expect(screen.getAllByRole('textbox')).toHaveLength(3)
  fireEvent.change(target, { target: { value: 'Vandring' } })
  const saved = {
    ...base,
    locale: 'sv',
    target: 'Vandring',
    availability: 'available',
    approved: true,
    protected: true,
    freshness: 'current',
  }
  request.mockImplementation((_path, method) =>
    Promise.resolve(method === 'PATCH' ? saved : [saved, { ...base, locale: 'cs' }]),
  )
  fireEvent.click(screen.getByRole('button', { name: /swedish.*required for publication/i }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Save translation' }))
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith(
      `translations/fields/hike/title/hike-1/sv`,
      'PATCH',
      expect.objectContaining({ action: 'save', source_fingerprint: 'english', text: 'Vandring' }),
    )
  })
  expect(screen.getByRole('textbox', { name: /title · czech/i })).toHaveValue('')
})

it('keeps the active long-text language and remembers whether English is shown', async () => {
  const view = render(
    <ManagedTranslationField
      field="hike.description_markdown"
      id="hike-1"
      label="Article"
      long
      sourceValue="Hike"
      editor={<textarea aria-label="Article · English" value="Hike" readOnly />}
    />,
  )
  fireEvent.click(await screen.findByRole('button', { name: /swedish/i }))
  expect(screen.getByRole('textbox', { name: 'English source' })).toHaveValue('Hike')
  fireEvent.click(screen.getByRole('button', { name: 'Hide English source' }))
  expect(screen.queryByRole('textbox', { name: 'English source' })).not.toBeInTheDocument()
  view.unmount()
  render(
    <ManagedTranslationField
      field="hike.description_markdown"
      id="hike-1"
      label="Article"
      long
      sourceValue="Hike"
      editor={<textarea aria-label="Article · English" value="Hike" readOnly />}
    />,
  )
  fireEvent.click(await screen.findByRole('button', { name: /czech/i }))
  expect(screen.getByRole('button', { name: 'Show English source' })).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'English source' })).not.toBeInTheDocument()
})

it('keeps independent drafts and advances the baseline after a metadata-only save', async () => {
  const initial = {
    ...base,
    locale: 'sv',
    target: 'Vandring',
    target_revision: 'before',
    approved: true,
    protected: true,
    availability: 'available',
    freshness: 'current',
  }
  let swedish = initial
  request.mockImplementation((_path, method, body) => {
    if (method === 'PATCH') {
      const action = (body as { action?: string } | undefined)?.action
      swedish =
        action === 'revoke_approval'
          ? { ...initial, target_revision: 'reviewed', approved: false }
          : { ...initial, target: 'Ny vandring', target_revision: 'edited' }
      return Promise.resolve(swedish)
    }
    return Promise.resolve([swedish, { ...base, locale: 'cs' }])
  })
  render(
    <ManagedTranslationField
      field={field}
      id="hike-1"
      label="Title"
      long={false}
      sourceValue="Hike"
      editor={<input aria-label="Title · English" />}
    />,
  )
  const sv = screen.getByRole('textbox', { name: /title · swedish/i })
  const cs = screen.getByRole('textbox', { name: /title · czech/i })
  await waitFor(() => {
    expect(sv).toHaveValue('Vandring')
  })
  fireEvent.change(sv, { target: { value: 'Ny vandring' } })
  fireEvent.change(cs, { target: { value: 'Česká túra' } })
  fireEvent.click(screen.getByRole('button', { name: 'Swedish' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Revoke approval' }))
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith(
      'translations/fields/hike/title/hike-1/sv',
      'PATCH',
      expect.objectContaining({ action: 'revoke_approval', text: null, target_revision: 'before' }),
    )
    expect(sv).toHaveValue('Ny vandring')
  })
  await screen.findByRole('button', { name: /swedish.*review/i })
  fireEvent.keyDown(sv, { key: 'Enter', ctrlKey: true })
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith(
      'translations/fields/hike/title/hike-1/sv',
      'PATCH',
      expect.objectContaining({ action: 'save', text: 'Ny vandring', target_revision: 'reviewed' }),
    )
    expect(cs).toHaveValue('Česká túra')
  })
})
