import { render, screen, within } from '@testing-library/react'

import type { AdminListItem, Relation } from '@/admin/listings'
import { CollectionDirectory } from '@/app/admin/ui/EntityList/CollectionDirectory'
import { Hikes } from '@/app/admin/ui/EntityList/Hikes'
import { Pages } from '@/app/admin/ui/EntityList/Pages'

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
