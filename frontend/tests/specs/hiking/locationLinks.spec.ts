/** @jest-environment node */
import { getPublicLocation, locationTranslations } from '@/api/locations'

jest.mock('server-only', () => ({}))
jest.mock('@/config/server', () => ({ serverConfig: { apiBaseUrl: 'https://api.example.test' } }))
jest.mock('@/api/client', () => ({}))
jest.mock('fets', () => ({
  createClient: () => ({
    '/api/locations/{location_id}': { get: (options: Lookup) => mockLocation(options) },
  }),
}))

type Lookup = { params: { location_id: string }; query: { locale: string } }
const mockLocation = jest.fn<Promise<Response>, [Lookup]>()
const current = { id: '00000000-0000-4000-8000-000000000001', name: 'Ridge' }

test('alternate links reuse the current name and read just that ID in the other locales', async () => {
  mockLocation.mockImplementation(({ query: { locale } }) =>
    Promise.resolve(
      Response.json({
        id: current.id,
        name: 'Åsen',
        published: locale === 'sv',
      }),
    ),
  )
  const entries = await locationTranslations('en', current)
  expect(entries).toHaveLength(2)
  expect(entries).toContainEqual({ locale: 'en', location: current })
  expect(entries).toContainEqual({ locale: 'sv', location: { ...current, name: 'Åsen' } })
  expect(mockLocation).toHaveBeenCalledTimes(2)
  for (const locale of ['sv', 'cs']) {
    expect(mockLocation).toHaveBeenCalledWith({
      params: { location_id: current.id },
      query: { locale },
    })
  }
})

test('distinguishes missing translations from a failed public read', async () => {
  mockLocation.mockResolvedValueOnce(new Response(null, { status: 404 }))
  await expect(getPublicLocation('cs', current.id)).resolves.toBeUndefined()
  mockLocation.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await expect(getPublicLocation('cs', current.id)).rejects.toThrow()
})
