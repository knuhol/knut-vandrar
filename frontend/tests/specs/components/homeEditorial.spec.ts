import { homeEditorial } from '@/app/[locale]/components/HomeContent/content'
import { stories, notes } from '@/app/[locale]/homeContent'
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
  getPlannedDistance: (...args: unknown[]) => mockPlan(...args),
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
  mockPhoto.mockRejectedValueOnce(new Error('gallery unavailable'))
  const { rows: result, note } = await homeEditorial('en', rows)
  expect(result).toHaveLength(1)
  expect(result[0]).toMatchObject({ slug: rows[2].slug, image: undefined })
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
  mockPlan.mockResolvedValue(60)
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
