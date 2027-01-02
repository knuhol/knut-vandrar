import { homeEditorial } from '@/app/[locale]/components/HomeContent/content'
import { stories, notes } from '@/app/[locale]/homeContent'
import { plannedOutline } from '@/app/[locale]/components/Hero/plannedOutline'
import { ongoingFacts } from '@/app/[locale]/components/Hero/ongoing'
import type { CollectionHike } from '@/api/hikes'
import type { Locale } from '@/i18n/routing'

const mockDetail = jest.fn<Promise<unknown>, [Locale, string, string]>()
const mockPhoto = jest.fn<Promise<unknown>, unknown[]>()
const mockPlan = jest.fn<Promise<unknown>, unknown[]>()
let mockSelection: string | undefined
jest.mock('server-only', () => ({}))
jest.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: () => (mockSelection === undefined ? undefined : { value: mockSelection }),
    }),
}))
jest.mock('@/api/hikes', () => ({
  getHike: (...args: [Locale, string, string]) => mockDetail(...args),
  getPublicPhoto: (...args: unknown[]) => mockPhoto(...args),
  getPlannedMap: (...args: unknown[]) => mockPlan(...args),
}))

const rows = [...stories, ...notes.filter((note) => note.id !== stories[1].id)].map(
  ({ id }, index) => ({
    id,
    slug: 'renamed-' + String(index),
    published: true,
    status: id === notes[2].id ? 'aborted' : 'completed',
  }),
) as CollectionHike[]

beforeEach(() => {
  mockSelection = undefined
  mockDetail.mockImplementation((locale: Locale, slug: string) =>
    Promise.resolve({ ...rows.find((item) => item.slug === slug), translation: { locale, slug } }),
  )
  mockPhoto.mockResolvedValue(undefined)
})

test.each(['en', 'sv', 'cs'] as const)(
  'resolves all seven notes to current public slugs and keeps the selected identity when unavailable in %s',
  async (locale) => {
    for (const [index, note] of notes.entries()) {
      mockSelection = String(index)
      const result = await homeEditorial(locale, rows)
      expect(result.index).toBe(index)
      expect(result.note?.slug).toBe(rows.find((row) => row.id === note.id)?.slug)
      expect(result.note?.quote).toBeTruthy()
      const unavailable = await homeEditorial(
        locale,
        rows.filter((row) => row.id !== note.id),
      )
      expect(unavailable).toMatchObject({ index, note: undefined })
    }
  },
)

test('filters unavailable destinations before requesting exact story photos and keeps text on gallery failure', async () => {
  mockSelection = '-1'
  mockDetail
    .mockRejectedValueOnce(new Error('gone'))
    .mockResolvedValueOnce({ ...rows[1], id: 'recycled' })
  const gallery = Promise.withResolvers<unknown>()
  mockPhoto.mockReturnValueOnce(gallery.promise)
  const { rows: result, note } = await homeEditorial('en', rows)
  expect(result).toHaveLength(1)
  expect(result[0]).toMatchObject({ slug: rows[2].slug })
  gallery.reject(new Error('gallery unavailable'))
  await expect(result[0].image).resolves.toBeUndefined()
  expect(mockPhoto).toHaveBeenCalledTimes(1)
  expect(mockPhoto).toHaveBeenCalledWith(stories[2].id, stories[2].photo, 'en')
  expect(mockDetail).toHaveBeenCalledWith('en', rows[2].slug, 'public')
  expect(note).toBeUndefined()
})

test('does not request substitutes with an empty public collection', async () => {
  const result = await homeEditorial('en', [])
  expect(result.rows).toHaveLength(0)
  expect(result.note).toBeUndefined()
  expect(mockPhoto).not.toHaveBeenCalled()
  expect(mockDetail).not.toHaveBeenCalled()
})

test('only matching published ongoing detail supplies the loop, start and itinerary distance', async () => {
  const row = {
    ...rows[0],
    status: 'ongoing' as const,
    country_codes: ['SE'],
    start_name: 'Fallback',
  }
  const ongoing = { id: row.id, locale: 'en' as const, slug: row.slug, awaiting_departure: false }
  const detail = {
    ...row,
    translation: { locale: 'en', slug: row.slug },
    start_point: 'Glava',
    track_collection_id: 'plan',
    tags: [{ id: 'c6c1e3d0-bf80-5a6c-b304-1062037028e6' }],
  }
  mockDetail.mockResolvedValueOnce({ ...detail, id: 'different' }).mockResolvedValueOnce(detail)
  mockPlan.mockResolvedValue({ total: 60_000 })
  expect(await ongoingFacts('en', ongoing, [row])).toMatchObject({
    start: 'Fallback',
    loop: undefined,
    distance: undefined,
  })
  expect(mockPlan).not.toHaveBeenCalled()
  expect(await ongoingFacts('en', ongoing, [row])).toMatchObject({
    loop: true,
    start: 'Glava',
    distance: 60,
    sweden: true,
  })
  expect(mockPlan).toHaveBeenCalledTimes(1)
})

test('reads an authorized replay in its source language while keeping public route requests anonymous', async () => {
  const replay = {
    id: 'replay',
    slug: 'test',
    locale: 'cs',
    awaiting_departure: false,
    announcement: {
      private_cover: true,
      title: 'Preview',
      geographic_label: null,
      cover_sources: null,
    },
  }
  mockDetail.mockResolvedValueOnce({
    ...replay,
    published: true,
    status: 'ongoing',
    translation: replay,
    location: { name: 'Sörmlandsleden', kind: 'trail', published: true },
    start_point: 'Svarvaretorp',
    track_collection_id: 'route',
  })
  mockPlan.mockResolvedValueOnce({ total: 588_000 })
  expect(await ongoingFacts('sv', replay, [])).toMatchObject({
    hikeLocale: 'cs',
    distance: 588,
    place: 'Sörmlandsleden',
    kind: 'trail',
    start: 'Svarvaretorp',
    sweden: false,
  })
  expect(mockDetail).toHaveBeenCalledWith('cs', 'test', 'viewer')
  expect(mockPlan).toHaveBeenCalledWith('replay', 'cs', 'viewer')
})

test('fits the public plan north up, compresses close points and keeps disconnected legs separate', async () => {
  const plan = {
    hike_status: 'planned',
    bounds: [
      [10, 59],
      [12, 61],
    ],
    lines: [
      [
        [10, 59],
        [10.001, 59],
        [11, 60],
      ],
      [
        [11, 61],
        [12, 60],
      ],
    ],
  }
  mockPlan.mockResolvedValueOnce(plan)
  expect(await plannedOutline('plan', 'en')).toBe('M32.0 76.0L50.0 40.0M50.0 4.0L68.0 40.0')
  expect(mockPlan).toHaveBeenCalledWith('plan', 'en')
  mockPlan
    .mockResolvedValueOnce({
      ...plan,
      lines: [
        [
          [10, 59],
          [10, 59],
        ],
      ],
    })
    .mockResolvedValueOnce({ ...plan, hike_status: 'ongoing' })
    .mockRejectedValueOnce(new Error('unavailable'))
  for (const id of ['empty', 'ongoing', 'gone']) {
    expect(await plannedOutline(id, 'en')).toBeUndefined()
  }
})

test('prefers verified locality and only attaches a published location kind to its own name', async () => {
  const row = {
    ...rows[0],
    status: 'ongoing' as const,
    hiking_locality: ' Route section ',
    country_codes: [],
  }
  const ongoing = { id: row.id, slug: row.slug, locale: 'cs', awaiting_departure: false }
  const detail = {
    ...row,
    translation: { slug: row.slug, locale: 'cs', hiking_locality: ' Glaskogen ' },
    location: { published: true, name: 'Glaskogen', kind: 'area' },
  }
  mockDetail
    .mockResolvedValueOnce(detail)
    .mockResolvedValueOnce({
      ...detail,
      translation: { ...detail.translation, hiking_locality: ' ' },
    })
    .mockResolvedValueOnce({
      ...detail,
      translation: { ...detail.translation, hiking_locality: null },
      location: { ...detail.location, published: false },
    })
  expect(await ongoingFacts('cs', ongoing, [row])).toMatchObject({
    place: 'Glaskogen',
    kind: 'area',
  })
  expect(await ongoingFacts('cs', ongoing, [row])).toMatchObject({
    place: 'Route section',
    kind: undefined,
  })
  expect(await ongoingFacts('cs', ongoing, [])).toMatchObject({
    place: undefined,
    kind: undefined,
    start: undefined,
  })
})
