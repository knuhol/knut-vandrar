import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { translationFixtures } from '../../support/managedTranslation'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources, type Json } from '@/admin/resources'
import { AdminPage } from '@/app/admin/ui/AdminPage/AdminPage'
import { EditorSection } from '@/app/admin/ui/EditorSection/EditorSection'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { ResourceEditor } from '@/app/admin/ui/ResourceEditor/ResourceEditor'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))
jest.mock('@/app/admin/ui/HikeWorkspace/HikeNavigation', () => ({ HikeNavigation: () => null }))

test('hike readiness highlights blocked relationships and missing required and optional translations', async () => {
  const location = { id: 'area', name: 'Fulufjället', kind: 'area', published: false }
  const template = { id: 'route', name: 'Draft route', published: false, stages: [] }
  const draft = {
    id: 'hike',
    location,
    status: 'completed',
    published: false,
    track_collection_id: template.id,
    route_direction: 'forward',
    time_zone: 'Europe/Stockholm',
    actual_start_at: '2026-09-17T08:00:00Z',
    actual_end_at: '2026-09-17T11:00:00Z',
    start_latitude: 60,
    start_longitude: 15,
    end_latitude: 60.1,
    end_longitude: 15,
    translation: {
      title: 'The long way',
      geographic_label: 'Dalarna',
      tagline: 'A day in Dalarna',
      description_markdown: 'The completed English article.',
    },
    cards: [{ type: 'youtube_video', url: 'https://www.youtube.com/watch?v=example' }],
    publication_blockers: [
      { loc: ['location_id'], msg: 'Select a published location.' },
      { loc: ['track_collection_id'], msg: 'Select a published route template.' },
    ],
  }
  HTMLElement.prototype.scrollIntoView = jest.fn()
  jest.mocked(api).mockImplementation((path) => {
    if (path === 'hikes/hike?locale=cs') {
      return Promise.resolve<Json>(draft)
    }
    if (path === 'hike-imports/hike/datasets') {
      return Promise.resolve({
        recorded: true,
        recorded_original: true,
        mapshare: true,
        mapshare_original: false,
      })
    }
    if (path.startsWith('locations/area')) {
      return Promise.resolve<Json>(location)
    }
    if (path.startsWith('track-collections/route')) {
      return Promise.resolve<Json>(template)
    }
    if (path === 'translations/fields/hike/title/hike') {
      return Promise.resolve(
        translationFixtures('hike', 'hike.title', 'The long way').map((unit) => ({
          ...unit,
        })),
      )
    }
    if (path === 'translations/fields/hike_geographic_label/geographic_label/hike') {
      return Promise.resolve(
        translationFixtures('hike', 'hike_geographic_label.geographic_label', 'Dalarna'),
      )
    }
    if (path === 'translations/fields/hike/tagline/hike') {
      return Promise.resolve(translationFixtures('hike', 'hike.tagline', 'A day in Dalarna'))
    }

    return Promise.resolve([])
  })
  render(
    <AdminPage>
      <ResourceEditor resource={resources[0]} recordId="hike" onDirtyChange={jest.fn()} />
    </AdminPage>,
  )

  const editor = messages.hikeEditor
  const labels = messages.editor.readiness
  const missing = (input: HTMLElement) => input.closest('[data-admin-field-missing]')
  const englishTitle = await screen.findByLabelText(`${editor.title} · English`)
  await waitFor(() => {
    expect(missing(englishTitle)).toBeInTheDocument()
  })
  expect(missing(screen.getByLabelText(`${editor.title} · Swedish`))).toBeInTheDocument()
  expect(
    missing(screen.getByLabelText(`${editor.title} · ${messages.galleryLanguages.cs}`)),
  ).not.toBeInTheDocument()

  const route = screen.getByRole('button', { name: editor.sections.route })
  expect(route).toHaveAccessibleDescription(labels.missing)
  fireEvent.click(route)
  for (const input of [
    screen.getByRole('combobox', { name: editor.location }),
    screen.getByRole('combobox', { name: messages.trackCollection }),
  ]) {
    expect(missing(input)).toBeInTheDocument()
    expect(input).not.toHaveAttribute('aria-invalid', 'true')
  }

  const geography = screen.getByRole('button', { name: editor.sections.geography })
  await waitFor(() => {
    expect(geography).toHaveAccessibleDescription(labels.missingTranslations)
  })
  fireEvent.click(geography)
  for (const language of ['English', 'Swedish']) {
    const input = screen.getByLabelText(`${editor.geoLabel} · ${language}`)
    expect(missing(input)).toBeInTheDocument()
    expect(input).not.toBeRequired()
  }

  const article = screen.getByRole('button', { name: editor.sections.article })
  expect(article).toHaveAccessibleDescription(labels.missingTranslations)
  fireEvent.click(article)
  expect(missing(screen.getByLabelText(`${editor.tagline} · English`))).toBeInTheDocument()

  expect(screen.getByRole('button', { name: editor.sections.cards })).toHaveAccessibleDescription(
    'Ready 1 card',
  )
  expect(
    screen.getByRole('button', { name: editor.sections.tracking }),
  ).toHaveAccessibleDescription('Ready Actual route GPX/ZIP')
})

test.each([
  { locality: null, translated: false },
  { locality: 'Rövarleden a Järnsjöleden', translated: false },
  { locality: 'Rövarleden a Järnsjöleden', translated: true },
])(
  'shows current optional locality warnings in General ($locality, translated=$translated)',
  async ({ locality, translated }) => {
    const title = 'Na stará známá místa'
    const hike = {
      id: 'hike',
      status: 'completed',
      actual_start_at: '2026-09-17T08:00:00Z',
      actual_end_at: '2026-09-17T11:00:00Z',
      published: true,
      time_zone: 'Europe/Stockholm',
      translation: { title, hiking_locality: locality },
    }
    jest.mocked(api).mockImplementation((path) => {
      if (path === 'hikes/hike?locale=cs') {
        return Promise.resolve(hike)
      }
      if (path === 'translations/fields/hike/title/hike') {
        return Promise.resolve(
          translationFixtures('hike', 'hike.title', title).map((unit) => ({
            ...unit,
            target: 'Back on familiar ground',
            availability: 'available',
          })),
        )
      }
      if (path === 'translations/fields/hike/hiking_locality/hike') {
        return Promise.resolve(
          translationFixtures('hike', 'hike.hiking_locality', locality).map((unit) => ({
            ...unit,
            publication_required: false,
            target: translated ? locality : null,
            protected: translated,
          })),
        )
      }

      return Promise.resolve([])
    })
    const { container } = render(
      <AdminPage>
        <ResourceEditor resource={resources[0]} recordId="hike" onDirtyChange={jest.fn()} />
      </AdminPage>,
    )
    await waitFor(
      () => {
        expect(container.querySelector('[data-admin-page]')).not.toHaveAttribute('hidden')
      },
      { timeout: 10_000 },
    )

    const editor = messages.hikeEditor
    const labels = messages.editor.readiness
    const general = screen.getByRole('button', { name: editor.general })
    if (general.getAttribute('aria-expanded') === 'false') {
      fireEvent.click(general)
    }
    const targets = ['English', 'Swedish'].map((language) =>
      screen.getByLabelText(`${editor.hikingLocality} · ${language}`),
    )
    await waitFor(() => {
      expect(general).toHaveAccessibleDescription(
        locality && !translated ? labels.missingTranslations : labels.ready,
      )
    })
    for (const target of targets) {
      if (locality && !translated) {
        expect(target).toHaveAccessibleDescription(messages.managedTranslations.missing)
        expect(target.closest('[data-admin-field-missing]')).toBeInTheDocument()
      } else if (!locality) {
        expect(target).toBeDisabled()
        expect(target.closest('[data-admin-field-missing]')).not.toBeInTheDocument()
      }
    }
    if (translated) {
      const source = screen.getByLabelText(/Hiking locality · Czech/)
      fireEvent.change(source, { target: { value: '' } })
      expect(general).toHaveAccessibleDescription(labels.ready)
      for (const target of targets) {
        expect(target).toBeDisabled()
      }
      fireEvent.change(source, { target: { value: locality } })
      for (const target of targets) {
        fireEvent.change(target, { target: { value: '' } })
      }
      expect(general).toHaveAccessibleDescription(labels.missingTranslations)
      fireEvent.change(source, { target: { value: '' } })
      expect(general).toHaveAccessibleDescription(labels.ready)
    }
    if (!locality) {
      const source = screen.getByLabelText(/Hiking locality · Czech/)
      fireEvent.change(source, { target: { value: 'Rövarleden' } })
      await waitFor(() => {
        expect(general).toHaveAccessibleDescription(labels.missingTranslations)
      })
      for (const target of targets) {
        expect(target).toHaveAccessibleDescription(messages.managedTranslations.missing)
        fireEvent.change(target, { target: { value: 'Rövarleden' } })
        expect(target).not.toHaveAccessibleDescription(messages.managedTranslations.missing)
      }
      await waitFor(() => {
        expect(general).toHaveAccessibleDescription(labels.ready)
      })
      fireEvent.change(targets[0], { target: { value: '' } })
      expect(targets[0]).toHaveAccessibleDescription(messages.managedTranslations.missing)
      await waitFor(() => {
        expect(general).toHaveAccessibleDescription(labels.missingTranslations)
      })
      fireEvent.change(targets[0], { target: { value: 'Rövarleden' } })
      await waitFor(() => {
        expect(general).toHaveAccessibleDescription(labels.ready)
      })
    }
    expect(
      screen.getByRole('button', { name: editor.sections.article }),
    ).not.toHaveAccessibleDescription(labels.missingTranslations)
  },
  15_000,
)

test('required sections show Ready with optional translation gaps and Missing alone if a requirement is unmet', () => {
  const section = (progress: 'ready' | 'missing') => (
    <EditorSections structure={[{ id: 'notes', title: 'Notes', progress, required: true }]}>
      <EditorSection sectionId="notes" title="Notes" translationsMissing />
    </EditorSections>
  )
  const { rerender } = render(section('ready'))
  const heading = screen.getByRole('button', { name: 'Notes' })
  const index = screen.getByRole('navigation', { name: 'Sections' }).querySelector('a')
  expect(heading).toHaveAccessibleDescription('Missing translations')
  expect(index).toHaveAccessibleName('Notes — Missing translations')

  rerender(section('missing'))
  expect(heading).toHaveAccessibleDescription('Missing')
  expect(index).toHaveAccessibleName('Notes — Missing')
})
