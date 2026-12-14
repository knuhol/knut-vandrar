import { fireEvent, render, screen, within } from '@testing-library/react'

import type { AdminListItem, Relation } from '@/admin/listings'
import { CollectionDirectory } from '@/app/admin/ui/EntityList/CollectionDirectory/CollectionDirectory'
import { Hikes } from '@/app/admin/ui/EntityList/Hikes/Hikes'
import { Pages } from '@/app/admin/ui/EntityList/Pages/Pages'
import { LocationRow } from '@/app/admin/ui/Locations/LocationRow/LocationRow'

const item = (id: string, title: string, fields: Partial<AdminListItem> = {}): AdminListItem => ({
  id,
  title,
  relations: [],
  ...fields,
})
const hike: Relation = {
  id: 'h',
  name: 'Forest crossing',
  entity: 'hike',
  role: 'owner',
  countries: [],
}

test('collections disclose linked entities with ownership and current selections', async () => {
  const location: Relation = { ...hike, id: 'loc', name: 'Forest trail', entity: 'trail' }
  const use: Relation = { ...hike, id: 'use', name: 'Another hike', role: 'selected' }
  render(
    <CollectionDirectory
      items={[
        item('c', 'Forest track', {
          status: 'hike',
          relations: [hike, { ...hike, role: 'selected' }],
        }),
        item('l', 'Trail track', {
          status: 'trail',
          relations: [location, use, { ...hike, role: 'selected' }],
        }),
        item('free', 'Spare track', { status: 'trail', relations: [location] }),
      ]}
    />,
  )
  expect(screen.queryByRole('link', { name: /Another hike/ })).toBeNull()
  expect(screen.queryByLabelText('1 hike for Forest track')).toBeNull()
  expect(
    screen.getByRole('link', { name: 'Forest crossing Owner · Current selection' }),
  ).toBeVisible()
  const disclosure = screen.getByLabelText('2 hikes for Trail track')
  expect(disclosure.closest('details')).not.toHaveAttribute('open')
  fireEvent.click(disclosure)
  await screen.findByRole('link', { name: 'Another hike Current selection' })
  const destinations = (title: string) => {
    const row = screen.getByRole('link', { name: title }).closest('li')
    if (!row) {
      throw new Error('Missing collection row')
    }

    return within(row)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
  }
  expect(destinations('Forest track')).toEqual(['/admin/track-collections/c', '/admin/hikes/h'])
  expect(destinations('Trail track')).toEqual([
    '/admin/track-collections/l',
    '/admin/locations/loc',
    '/admin/hikes/use',
    '/admin/hikes/h',
  ])
  expect(destinations('Spare track')).toEqual([
    '/admin/track-collections/free',
    '/admin/locations/loc',
  ])
})

test('locations render one direct entity and retain zero-count cards', () => {
  render(
    <LocationRow
      location={{
        id: 'loc',
        name: 'Forest trail',
        kind: 'trail',
        published: true,
        has_published_hikes: true,
        hike_count: 1,
        track_collection_count: 0,
        single_hike: { id: 'h', name: 'Forest crossing' },
      }}
    />,
  )
  expect(screen.getByRole('link', { name: 'Forest crossing' })).toHaveAttribute(
    'href',
    '/admin/hikes/h',
  )
  expect(screen.queryByLabelText('1 hike for Forest trail')).toBeNull()
  expect(screen.getByText('0 route templates')).toBeVisible()
})

test('a hike distinguishes its own collection and its current route choice', () => {
  const track = { ...hike, entity: 'trackCollection' as const }
  render(
    <Hikes
      items={[
        item('h', 'Forest crossing', {
          relations: [
            { ...track, id: 'old', name: 'Earlier route', role: 'owned' },
            { ...track, id: 'plan', name: 'Spring route', role: 'selected' },
          ],
        }),
      ]}
    />,
  )
  expect(screen.getByText('Linked route templates')).toBeVisible()
  expect(screen.getByText('Selected')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Spring route Selected' })).toHaveAttribute(
    'href',
    '/admin/track-collections/plan',
  )
  expect(screen.getByRole('link', { name: 'Earlier route' })).toHaveAttribute(
    'href',
    '/admin/track-collections/old',
  )
})

test('each logical page exposes only its stored language variants with the public route and edit destination', () => {
  render(
    <Pages
      descending={false}
      items={[
        item('en', 'About me', { context: 'about', status: 'en', published: true }),
        item('sv', 'Om mig', { context: 'about', status: 'sv', published: false }),
        item('cs', 'Poznámky', {
          context: 'czech-translation-notes',
          status: 'cs',
          published: true,
        }),
      ]}
    />,
  )
  for (const [country, language] of [
    ['gb', 'English'],
    ['cz', 'Czech'],
    ['se', 'Swedish'],
  ]) {
    expect(screen.getByRole('img', { name: language })).toHaveAttribute(
      'src',
      `/assets/flags/${country}.svg`,
    )
    expect(screen.queryByText(language)).not.toBeInTheDocument()
  }
  const about = within(screen.getByRole('region', { name: 'About' }))
  expect(about.getByRole('link', { name: 'Swedish Om mig' })).toHaveAttribute(
    'href',
    '/admin/page-locales/sv',
  )
  expect(about.getByText('/sv/om-mig')).toBeVisible()
  expect(about.getByText('Draft')).toBeVisible()
  const notes = within(screen.getByRole('region', { name: 'Czech translation notes' }))
  expect(notes.getAllByRole('link')).toHaveLength(1)
  expect(notes.getByText('/cs/poznamky-k-prekladum')).toBeVisible()
  expect(notes.queryByText('English')).toBeNull()
})
