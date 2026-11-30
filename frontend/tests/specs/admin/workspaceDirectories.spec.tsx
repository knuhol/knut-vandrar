import { render, screen, within } from '@testing-library/react'

import type { AdminListItem, Relation } from '@/admin/listings'
import { CollectionDirectory } from '@/app/admin/ui/EntityList/CollectionDirectory'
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

test('a collection links a hike once and distinguishes each association role from an unassigned collection', () => {
  render(
    <CollectionDirectory
      items={[
        item('c', 'Forest track', {
          status: 'hike',
          relations: [hike, { ...hike, role: 'selected' }, { ...hike, role: 'stages' }],
        }),
        item('free', 'Spare track', { status: 'unattached' }),
      ]}
    />,
  )
  expect(screen.getAllByRole('link', { name: 'Forest crossing' })).toHaveLength(1)
  expect(screen.getByText('Owner · Selected by · Recorded stages')).toBeVisible()
  expect(
    within(screen.getByRole('region', { name: 'Unassigned' })).getByRole('link', {
      name: 'Spare track',
    }),
  ).toHaveAttribute('href', '/admin/track-collections/free')
})

test('region members show only their own countries and hikes', () => {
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
            { ...hike, role: 'member', parent_id: 'b' },
          ],
        }),
      ]}
    />,
  )
  expect(screen.getByRole('link', { name: 'Border region' })).toHaveAttribute(
    'href',
    '/admin/regions/r',
  )
  expect(screen.getByText('Trail · Sweden')).toBeVisible()
  expect(screen.getByText('Area · Finland')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Forest crossing' })).toHaveAttribute(
    'href',
    '/admin/hikes/h',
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
  const about = within(screen.getByRole('region', { name: 'About' }))
  expect(about.getByRole('link', { name: 'Om mig' })).toHaveAttribute(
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
