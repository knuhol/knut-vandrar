import { Stack } from '@mui/material'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api } from '@/admin/client'
import {
  ManagedTranslationField,
  ManagedTranslationScope,
} from '@/app/admin/ui/ManagedTranslationField/ManagedTranslationField'
import { captureSectionTranslations, type CaptureTargetEdits } from '@/admin/managedTranslations'
import { saveFormShortcut } from '@/admin/shortcuts'
import { TranslationRequest } from '@/app/admin/ui/Translations/Translations'

jest.mock('@/admin/client')
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <h2>{children.replace(/^## /, '')}</h2>,
}))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))
const request = jest.mocked(api)
const FIELD = 'hike.title'
const base = {
  field_type: FIELD,
  owner_id: 'hike-1',
  label: 'Title',
  locale_enabled: true,
  long: false,
  source: 'Hike',
  source_fingerprint: 'source',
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

function SectionFixture({ children, source }: { children: ReactNode; source?: string }) {
  const fields = useRef(new Map<string, CaptureTargetEdits>())
  const scope = useMemo(
    () => ({
      id: 'hike-1',
      onDirty: jest.fn(),
      register(field: string, capture: CaptureTargetEdits | null) {
        if (capture) {
          fields.current.set(field, capture)
        } else {
          fields.current.delete(field)
        }
      },
    }),
    [],
  )
  async function saveSection() {
    const targets = captureSectionTranslations(fields.current.values())
    targets.accept(
      await api('hikes/hike-1', 'PATCH', {
        changes:
          source === undefined
            ? []
            : [{ path: ['source', 'title'], before: 'Hike', value: source }],
        translation_changes: await targets.prepare(),
      }),
    )
  }

  return (
    <ManagedTranslationScope.Provider value={scope}>
      <Stack
        component="form"
        onKeyDown={saveFormShortcut}
        onSubmit={(event) => {
          event.preventDefault()
          void saveSection()
        }}
      >
        {children}
        <button type="submit">Save section</button>
      </Stack>
    </ManagedTranslationScope.Provider>
  )
}

function normalized(body: unknown, action?: 'save' | 'approve' | 'promote') {
  return (body as { value: string }[]).map(({ value }) => ({
    value,
    empty: false,
    changed: true,
    action: action ?? null,
  }))
}

beforeEach(() => {
  request.mockReset()
  window.localStorage.clear()
  request.mockResolvedValue([
    { ...base, locale: 'sv' },
    { ...base, locale: 'en' },
  ])
})

it('edits independent short text rows and saves with the keyboard save shortcut', async () => {
  render(
    <SectionFixture>
      <ManagedTranslationField
        field={FIELD}
        id="hike-1"
        label="Title"
        long={false}
        editor={{
          value: 'Hike',
          multiline: false,
          slotProps: { htmlInput: { 'aria-label': 'Title · Czech (source)', readOnly: true } },
        }}
      />
    </SectionFixture>,
  )
  const target = screen.getByRole('textbox', { name: /title · swedish/i })
  await waitFor(() => {
    expect(target).toBeEnabled()
  })
  expect(screen.getAllByRole('textbox')).toHaveLength(3)
  expect(target).toBeInstanceOf(HTMLTextAreaElement)
  expect(screen.getByRole('textbox', { name: /title · english/i })).toBeInstanceOf(
    HTMLTextAreaElement,
  )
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
  request.mockImplementation((path, method, body) => {
    let result
    if (path === 'translations/normalize') {
      result = normalized(body)
    } else if (method === 'PATCH') {
      result = { section_translations: [saved] }
    } else {
      result = [saved, { ...base, locale: 'en' }]
    }

    return Promise.resolve(result)
  })
  fireEvent.keyDown(target, { key: 'Enter', ctrlKey: true })
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith('hikes/hike-1', 'PATCH', {
      changes: [],
      translation_changes: [
        expect.objectContaining({ source_fingerprint: 'source', text: 'Vandring' }),
      ],
    })
  })
  expect(screen.getByRole('textbox', { name: /^title · english$/i })).toHaveValue('')
})

it('retains the focused text and selection while a saved translation refreshes', async () => {
  const initial = { ...base, locale: 'sv', target: 'Vandring', availability: 'available' }
  const saved = {
    ...initial,
    target: 'Ny vandring',
    target_revision: 'acknowledged',
    approved: true,
    protected: true,
    freshness: 'current',
  }
  let writing = false
  let finishRefresh!: () => void
  const refreshed = new Promise<Record<string, string | boolean | null>[]>((resolve) => {
    finishRefresh = () => {
      resolve([saved, { ...base, locale: 'en' }])
    }
  })
  request.mockImplementation((path, method, body) => {
    if (path === 'translations/normalize') {
      return Promise.resolve(normalized(body))
    }
    if (method === 'PATCH') {
      writing = true
      return Promise.resolve({ section_translations: [saved] })
    }

    return writing ? refreshed : Promise.resolve([initial, { ...base, locale: 'en' }])
  })
  render(
    <SectionFixture>
      <ManagedTranslationField
        field={FIELD}
        id="hike-1"
        label="Title"
        long={false}
        editor={{ value: 'Hike' }}
      />
    </SectionFixture>,
  )
  const target = await screen.findByDisplayValue<HTMLInputElement>('Vandring')
  target.focus()
  fireEvent.change(target, { target: { value: 'Ny vandring ' } })
  target.setSelectionRange(3, 5)
  fireEvent.keyDown(target, { key: 'Enter', ctrlKey: true })
  await waitFor(() => {
    expect(request.mock.calls.filter(([, method]) => method === 'GET')).toHaveLength(2)
  })
  expect(target).toHaveValue('Ny vandring ')
  expect(target).toHaveFocus()
  expect([target.selectionStart, target.selectionEnd]).toEqual([3, 5])
  fireEvent.blur(target)
  expect(target).toHaveValue('Ny vandring')
  await act(async () => {
    finishRefresh()
    await refreshed
  })
})

it('keeps the active long-text language and remembers whether Czech is shown', async () => {
  const view = render(
    <ManagedTranslationField
      field="hike.description_markdown"
      id="hike-1"
      label="Article"
      long
      editor={{
        value: 'Hike',
        multiline: true,
        slotProps: { htmlInput: { 'aria-label': 'Article · English', readOnly: true } },
      }}
    />,
  )
  fireEvent.click(await screen.findByRole('button', { name: /swedish/i }))
  expect(screen.getByText('Hike', { exact: true })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Hide Czech source' }))
  expect(screen.queryByText('Hike', { exact: true })).not.toBeInTheDocument()
  view.unmount()
  render(
    <ManagedTranslationField
      field="hike.description_markdown"
      id="hike-1"
      label="Article"
      long
      editor={{
        value: 'Hike',
        multiline: true,
        slotProps: { htmlInput: { 'aria-label': 'Article · English', readOnly: true } },
      }}
    />,
  )
  fireEvent.click(await screen.findByRole('button', { name: /english/i }))
  expect(screen.getByRole('button', { name: 'Show Czech source' })).toBeVisible()
  expect(screen.queryByText('Hike', { exact: true })).not.toBeInTheDocument()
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
  request.mockImplementation((path, method, body) => {
    if (path === 'translations/normalize') {
      return Promise.resolve(normalized(body))
    }
    if (path === 'hikes/hike-1') {
      swedish = { ...initial, target: 'Ny vandring', target_revision: 'edited' }
      return Promise.resolve({
        section_translations: [swedish, { ...base, locale: 'en', target: 'Česká túra' }],
      })
    }
    if (method === 'PATCH') {
      const action = (body as { action?: string } | undefined)?.action
      swedish =
        action === 'revoke_approval'
          ? { ...initial, target_revision: 'reviewed', approved: false }
          : { ...initial, target: 'Ny vandring', target_revision: 'edited' }

      return Promise.resolve(swedish)
    }

    return Promise.resolve([swedish, { ...base, locale: 'en' }])
  })
  render(
    <SectionFixture>
      <ManagedTranslationField
        field={FIELD}
        id="hike-1"
        label="Title"
        long={false}
        editor={{
          value: 'Hike',
          multiline: false,
          slotProps: { htmlInput: { 'aria-label': 'Title · Czech (source)', readOnly: true } },
        }}
      />
    </SectionFixture>,
  )
  const sv = screen.getByRole('textbox', { name: /title · swedish/i })
  const cs = screen.getByRole('textbox', { name: /^title · english$/i })
  await waitFor(() => {
    expect(sv).toHaveValue('Vandring')
  })
  fireEvent.change(sv, { target: { value: 'Ny vandring' } })
  fireEvent.change(cs, { target: { value: 'Česká túra' } })
  fireEvent.click(screen.getByRole('button', { name: 'Swedish' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Revoke approval' }))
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
    expect(request).toHaveBeenCalledWith('hikes/hike-1', 'PATCH', {
      changes: [],
      translation_changes: [
        expect.objectContaining({ locale: 'en', text: 'Česká túra' }),
        expect.objectContaining({ locale: 'sv', text: 'Ny vandring', target_revision: 'reviewed' }),
      ],
    })
    expect(cs).toHaveValue('Česká túra')
  })
})

it('anticipates staleness from unsaved English and restores the persistent state after reverting', async () => {
  const available = {
    ...base,
    locale: 'sv',
    target: 'Vandring',
    availability: 'available',
    freshness: 'current',
    approved: true,
    configuration_id: 'configured',
  }
  request.mockImplementation((path, _method, body) =>
    Promise.resolve(
      path === 'translations/normalize' ? normalized(body) : [available, { ...base, locale: 'en' }],
    ),
  )

  const renderField = (sourceValue: string) => (
    <ManagedTranslationField
      field={FIELD}
      id="hike-1"
      label="Title"
      long={false}
      editor={{
        value: sourceValue,
        slotProps: { htmlInput: { 'aria-label': 'Title · Czech (source)', readOnly: true } },
      }}
    />
  )
  const view = render(renderField('Hike'))
  await screen.findByDisplayValue('Vandring')
  expect(screen.getByRole('button', { name: 'Swedish' })).toBeVisible()
  view.rerender(renderField('Hike revised'))
  const anticipated = await screen.findByRole('button', { name: /Swedish.*will become outdated/i })
  expect(anticipated).toBeVisible()
  fireEvent.keyDown(anticipated, { key: 'ArrowDown' })
  expect(await screen.findByRole('button', { name: 'Request retranslation' })).toBeVisible()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(anticipated).toHaveFocus()
  view.rerender(renderField('Hike'))
  expect(screen.getByRole('button', { name: 'Swedish' })).toBeVisible()
  expect(
    request.mock.calls.every(
      ([path, method]) => method === 'GET' || path === 'translations/normalize',
    ),
  ).toBe(true)
})

it('shows both saved and future states and submits both selected transitions together', async () => {
  const timestamp = '2026-11-29T08:14:00Z'
  const swedish = {
    ...base,
    locale: 'sv',
    target: 'Vandring',
    availability: 'available',
    freshness: 'outdated',
    protected: true,
    approved: true,
    source_changed_at: timestamp,
    target_changed_at: timestamp,
    target_revision: 'sv-revision',
    retranslation_requested: false,
  }
  const czech = { ...swedish, locale: 'en', target: 'Túra', target_revision: 'cs-revision' }
  const item = {
    ...swedish,
    key: 'hike.title:hike-1',
    owner: { entity: 'hike', id: 'hike-1', title: 'The trail', path: '/admin/hikes/hike-1' },
  }
  const focus = { item, other_target: czech, total: 1, position: 1, next: null, previous: null }
  let saved = false
  request.mockImplementation((path, method, body) => {
    if (path === 'translations/normalize') {
      return Promise.resolve(normalized(body, 'save'))
    }
    if (method === 'PATCH') {
      saved = true
      return Promise.resolve([
        { ...czech, target: 'Nová túra', approved: true, protected: true, freshness: 'current' },
        { ...swedish, approved: true, freshness: 'current' },
      ])
    }
    if (path === 'translations/editorial-counts') {
      return Promise.resolve({ ai: 0, manual: saved ? 0 : 1, review: 0 })
    }

    return Promise.resolve(saved ? { ...focus, total: 0, item: null, other_target: null } : focus)
  })
  render(<TranslationRequest />)
  const target = await screen.findByRole('textbox', { name: 'English' })
  expect(target).toHaveValue('Túra')
  expect(screen.getAllByText('After saving')).toHaveLength(2)
  expect(screen.getAllByText('Current and approved')).toHaveLength(2)
  expect(screen.getByText(/^Last changed ·/)).toBeVisible()
  expect(screen.getAllByText(/^Last saved text change ·/)).toHaveLength(2)
  fireEvent.change(target, { target: { value: 'Nová túra' } })
  const save = screen.getByRole('button', { name: 'Save and next' })
  expect(save).toHaveAttribute('aria-keyshortcuts', 'Control+Enter')
  expect(save).toHaveTextContent('Ctrl ↵')
  fireEvent.keyDown(target, { key: 'Enter' })
  expect(request.mock.calls.some(([, method]) => method === 'PATCH')).toBe(false)
  fireEvent.keyDown(target, { key: 'Enter', ctrlKey: true, repeat: true })
  expect(request.mock.calls.some(([, method]) => method === 'PATCH')).toBe(false)
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith('translations/fields/hike/title/hike-1', 'PATCH', {
      changes: [
        expect.objectContaining({
          locale: 'en',
          action: 'save',
          text: 'Nová túra',
          target_revision: 'cs-revision',
        }),
        expect.objectContaining({
          locale: 'sv',
          action: 'promote',
          text: null,
          target_revision: 'sv-revision',
        }),
      ],
    })
  })
  await screen.findByText('No items are waiting.')
})

it('previews the active contextual translation with its unsaved text', async () => {
  const article = {
    ...base,
    field_type: 'hike.description_markdown',
    long: true,
    target: 'Sparad text',
    availability: 'available',
    locale: 'sv',
  }
  request.mockResolvedValue([article, { ...article, locale: 'en', target: 'Uložený text' }])
  render(
    <ManagedTranslationField
      field={article.field_type}
      id="hike-1"
      label="Article"
      long
      editor={{ value: 'Hike', multiline: true, markdown: true }}
    />,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Swedish' }))
  const target = await screen.findByRole('textbox', { name: 'Article · Swedish' })
  fireEvent.change(target, { target: { value: '## Osparad text' } })
  fireEvent.click(screen.getByRole('button', { name: 'Preview Markdown' }))
  expect(await screen.findByRole('heading', { name: 'Osparad text', level: 2 })).toBeVisible()
  expect(target).toHaveValue('## Osparad text')
  fireEvent.click(screen.getByRole('button', { name: 'Hide preview' }))
  expect(screen.queryByRole('heading', { name: 'Osparad text' })).not.toBeInTheDocument()
  expect(target).toHaveValue('## Osparad text')
  expect(
    request.mock.calls.every(
      ([path, method]) => method === 'GET' || path === 'translations/normalize',
    ),
  ).toBe(true)
})

it('previews each Markdown translation in the editorial queue and keeps plain Enter available', async () => {
  const translated = {
    ...base,
    field_type: 'hike.summary_markdown',
    label: 'Hike summary',
    long: true,
    availability: 'available',
    freshness: 'outdated',
    protected: true,
  }
  const swedish = { ...translated, locale: 'sv', target: 'Sparad text' }
  const czech = { ...translated, locale: 'en', target: 'Uložený text' }
  const item = {
    ...swedish,
    key: 'hike.summary_markdown:hike-1',
    owner: { entity: 'hike', id: 'hike-1', title: 'The trail', path: '/admin/hikes/hike-1' },
  }
  const focus = { item, other_target: czech, total: 1, position: 1, next: null, previous: null }
  request.mockImplementation((path) =>
    Promise.resolve(
      path === 'translations/editorial-counts' ? { ai: 0, manual: 1, review: 1 } : focus,
    ),
  )
  render(<TranslationRequest />)
  const target = await screen.findByRole('textbox', { name: 'English' })
  fireEvent.change(target, { target: { value: '## Nový text' } })
  expect(fireEvent.keyDown(target, { key: 'Enter' })).toBe(true)
  fireEvent.click(screen.getAllByRole('button', { name: 'Preview Markdown' })[0])
  expect(await screen.findByRole('heading', { name: 'Nový text' })).toBeVisible()
  expect(target).toHaveValue('## Nový text')
  expect(
    request.mock.calls.every(
      ([path, method]) => method === 'GET' || path === 'translations/normalize',
    ),
  ).toBe(true)
})

it('ignores a stale normalization response and preserves new input through a failed request', async () => {
  const available = {
    ...base,
    locale: 'sv',
    target: 'Vandring',
    availability: 'available',
    freshness: 'current',
  }
  const first = Promise.withResolvers<Awaited<ReturnType<typeof api>>>()
  const latest = Promise.withResolvers<Awaited<ReturnType<typeof api>>>()
  let firstSignal: AbortSignal | undefined
  request.mockImplementation((path, _method, body, signal) => {
    if (path !== 'translations/normalize') {
      return Promise.resolve([available, { ...base, locale: 'en' }])
    }
    const [{ value }] = body as { value: string }[]
    if (value === 'Older input') {
      firstSignal = signal
      return first.promise
    }

    return latest.promise
  })
  const fieldEditor = (value: string) => (
    <ManagedTranslationField
      field={FIELD}
      id="hike-1"
      label="Title"
      long={false}
      editor={{
        value,
        slotProps: { htmlInput: { 'aria-label': 'Source value' } },
      }}
    />
  )
  const view = render(fieldEditor('Hike'))
  await screen.findByDisplayValue('Vandring')
  view.rerender(fieldEditor('Older input'))
  await waitFor(() => {
    expect(firstSignal).toBeDefined()
  })
  view.rerender(fieldEditor('Newest input'))
  await waitFor(() => {
    expect(request.mock.calls.filter(([path]) => path === 'translations/normalize')).toHaveLength(2)
  })
  expect(firstSignal?.aborted).toBe(true)
  await act(async () => {
    latest.reject(new Error('Normalization temporarily unavailable'))
    first.resolve([{ value: 'Older input', empty: false, changed: true }])
    await first.promise
  })
  expect(screen.getByRole('textbox', { name: 'Source value' })).toHaveValue('Newest input')
  expect(screen.queryByRole('button', { name: /will become outdated/ })).not.toBeInTheDocument()
})

function RapidTranslationEditor() {
  const [source, setSource] = useState('Hike')
  return (
    <SectionFixture source={source}>
      <ManagedTranslationField
        field={FIELD}
        id="hike-1"
        label="Title"
        long={false}
        editor={{
          value: source,
          onChange: (event) => {
            setSource(event.target.value)
          },
          slotProps: { htmlInput: { 'aria-label': 'Source value' } },
        }}
      />
    </SectionFixture>
  )
}

it('sends the latest source and both targets before the source preview responds', async () => {
  const preview = Promise.withResolvers<Awaited<ReturnType<typeof api>>>()
  request.mockImplementation((path, method, body) => {
    if (path === 'translations/normalize') {
      return (body as { value: string }[]).some(({ value }) => value === 'New hike')
        ? preview.promise
        : Promise.resolve(normalized(body))
    }
    return Promise.resolve(
      method === 'PATCH'
        ? {}
        : [
            { ...base, locale: 'sv' },
            { ...base, locale: 'en' },
          ],
    )
  })

  render(<RapidTranslationEditor />)
  const swedish = screen.getByRole('textbox', { name: /title · swedish/i })
  const czech = screen.getByRole('textbox', { name: /^title · english$/i })
  await waitFor(() => {
    expect(swedish).toBeEnabled()
  })
  fireEvent.change(screen.getByRole('textbox', { name: 'Source value' }), {
    target: { value: 'New hike' },
  })
  expect(swedish).toBeEnabled()
  expect(czech).toBeEnabled()
  fireEvent.change(swedish, { target: { value: 'Ny vandring' } })
  fireEvent.change(czech, { target: { value: 'Nová túra' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save section' }))

  await waitFor(() => {
    expect(request).toHaveBeenCalledWith('hikes/hike-1', 'PATCH', {
      changes: [{ path: ['source', 'title'], before: 'Hike', value: 'New hike' }],
      translation_changes: [
        expect.objectContaining({
          locale: 'en',
          text: 'Nová túra',
          source_revision: 'source-revision',
        }),
        expect.objectContaining({
          locale: 'sv',
          text: 'Ny vandring',
          source_revision: 'source-revision',
        }),
      ],
    })
  })
})

it('keeps both gallery caption drafts in textareas and accepts a longer wrapped caption', async () => {
  const caption = { ...base, field_type: 'photo.caption', label: 'Caption' }
  const english = { ...caption, locale: 'en', target: 'Along the shore' }
  const swedish = { ...caption, locale: 'sv', target: 'Längs stranden' }
  const item = {
    ...english,
    key: 'photo.caption:photo-1',
    owner: { entity: 'photo', id: 'photo-1', title: 'The trail', path: '/admin/hikes/hike-1' },
  }
  const focus = { item, other_target: swedish, total: 1, position: 1, next: null, previous: null }
  request.mockImplementation((path) =>
    Promise.resolve(
      path === 'translations/editorial-counts' ? { ai: 0, manual: 1, review: 1 } : focus,
    ),
  )
  render(<TranslationRequest />)
  const en = await screen.findByRole('textbox', { name: 'English' })
  const sv = screen.getByRole('textbox', { name: 'Swedish' })
  expect(en).toBeInstanceOf(HTMLTextAreaElement)
  expect(sv).toBeInstanceOf(HTMLTextAreaElement)
  const longer =
    'Along the shore, just outside the forest.' + '\n' + 'The light was changing as we walked.'
  fireEvent.change(en, { target: { value: longer } })
  expect(en).toHaveValue(longer)
  expect(sv).toHaveValue('Längs stranden')
})
