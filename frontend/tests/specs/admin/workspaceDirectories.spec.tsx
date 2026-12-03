import { fireEvent, render, screen, within } from '@testing-library/react'

import type { AdminListItem, Relation } from '@/admin/listings'
import { CollectionDirectory } from '@/app/admin/ui/EntityList/CollectionDirectory'
import { Hikes } from '@/app/admin/ui/EntityList/Hikes'
import { Pages } from '@/app/admin/ui/EntityList/Pages'
import { Regions } from '@/app/admin/ui/EntityList/Regions'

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

test('collections show ownership, selections and historical use independently', () => {
  const location: Relation = { ...hike, id: 'loc', name: 'Forest trail', entity: 'trail' }
  const use: Relation = { ...hike, id: 'use', name: 'Another hike', role: 'selected' }
  render(
    <CollectionDirectory
      items={[
        item('c', 'Forest track', { status: 'hike', relations: [hike, use] }),
        item('l', 'Trail track', { status: 'trail', relations: [location, hike, use] }),
        item('s', 'Shared track', {
          status: 'unattached',
          relations: [use, { ...use, role: 'stages' }, { ...hike, role: 'stages' }],
        }),
        item('free', 'Spare track', { status: 'unattached' }),
      ]}
    />,
  )
  for (const caption of ['Linked trail', 'Linked hikes']) {
    expect(screen.getAllByText(caption)[0]).toBeVisible()
  }
  const destinations = (title: string) => {
    const row = screen.getByRole('link', { name: title }).closest('li')
    if (!row) {
      throw new Error('Missing collection row')
    }
    return within(row)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
  }
  expect(destinations('Forest track')).toEqual([
    '/admin/track-collections/c',
    '/admin/hikes/h',
    '/admin/hikes/use',
  ])
  expect(destinations('Trail track')).toEqual([
    '/admin/track-collections/l',
    '/admin/locations/loc',
    '/admin/hikes/h',
    '/admin/hikes/use',
  ])
  expect(destinations('Shared track')).toEqual([
    '/admin/track-collections/s',
    '/admin/hikes/use',
    '/admin/hikes/h',
  ])
  expect(destinations('Spare track')).toEqual(['/admin/track-collections/free'])
})

test('a hike distinguishes its own collection, its route choice and progress on other tracks', () => {
  const track = { ...hike, entity: 'trackCollection' as const }
  render(
    <Hikes
      items={[
        item('h', 'Forest crossing', {
          relations: [
            { ...track, id: 'plan', name: 'Spring route', role: 'owned' },
            { ...track, id: 'plan', name: 'Spring route', role: 'selected' },
            { ...track, id: 'old', name: 'Earlier route', role: 'stages' },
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
  expect(screen.getByText('Stage progress')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Earlier route Stage progress' })).toHaveAttribute(
    'href',
    '/admin/track-collections/old',
  )
})

test('regions show member locations and their countries', () => {
  render(
    <Regions
      items={[
        item('r', 'Border region', {
          relations: [
            { id: 'a', name: 'Western trail', role: 'member', entity: 'trail', countries: ['SE'] },
            {
              id: 'b',
              name: 'Eastern hills',
              role: 'member',
              entity: 'hikingArea',
              countries: ['FI'],
            },
            { ...hike, role: 'member' },
          ],
        }),
      ]}
    />,
  )
  expect(screen.getByRole('link', { name: 'Border region' })).toHaveAttribute(
    'href',
    '/admin/regions/r',
  )
  const area = screen.getByLabelText('1 hiking area for Border region')
  const trail = screen.getByLabelText('1 trail for Border region')
  expect(screen.queryByText('Eastern hills')).toBeNull()
  expect(screen.queryByText('Western trail')).toBeNull()
  for (const summary of [area, trail]) {
    const details = summary.closest('details')
    if (!details) {
      throw new Error('Missing relationship disclosure')
    }
    details.open = true
    fireEvent(details, new Event('toggle'))
  }
  expect(screen.getByRole('link', { name: 'Eastern hills Finland' })).toHaveAttribute(
    'href',
    '/admin/locations/b',
  )
  expect(screen.getByRole('link', { name: 'Western trail Sweden' })).toHaveAttribute(
    'href',
    '/admin/locations/a',
  )
  expect(screen.queryByRole('link', { name: 'Forest crossing' })).toBeNull()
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
