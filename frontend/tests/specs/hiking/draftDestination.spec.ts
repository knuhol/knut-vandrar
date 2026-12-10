/** @jest-environment node */
import { NextRequest } from 'next/server'

import { adminApiHeaders } from '@/api/client'
import { GET } from '@/app/api/admin/draftDestination/route'

jest.mock('server-only', () => ({}))
jest.mock('@/config/server', () => ({ serverConfig: { apiBaseUrl: 'https://api.example.test' } }))
jest.mock('@/api/client', () => ({
  adminApiHeaders: jest.fn(),
  client: {
    '/api/hikes': { get: (options: unknown) => mockHikes(options) },
  },
}))

const mockHikes = jest.fn<Promise<Response>, [unknown]>()

test('does not request drafts without an authenticated admin session', async () => {
  jest.mocked(adminApiHeaders).mockResolvedValue(undefined)
  const response = await GET(new NextRequest('https://example.test/api/admin/draftDestination'))

  expect(mockHikes).not.toHaveBeenCalled()
  expect(response.status).toBe(204)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

test.each([{ items: [] }, { items: [{ published: true }] }])(
  'leaves the visitor in place without visible drafts ($items)',
  async ({ items }) => {
    jest.mocked(adminApiHeaders).mockResolvedValue({ Authorization: 'Bearer fixture' })
    mockHikes.mockResolvedValue(Response.json({ items }))

    const response = await GET(new NextRequest('https://example.test/api/admin/draftDestination'))
    expect(response.status).toBe(204)
  },
)

test.each([
  ['', 'cs', '/cs/hiky'],
  ['?locale=en', 'en', '/en/hikes'],
] as const)(
  'uses the requested language or the saved public language (%s)',
  async (query, locale, path) => {
    jest.mocked(adminApiHeaders).mockResolvedValue({ Authorization: 'Bearer fixture' })
    mockHikes.mockResolvedValue(Response.json({ items: [{ published: false }] }))
    const request = new NextRequest(`https://example.test/api/admin/draftDestination${query}`, {
      headers: { Cookie: 'NEXT_LOCALE=cs' },
    })

    const response = await GET(request)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(mockHikes).toHaveBeenCalledWith({ query: { locale, limit: 1 } })
    expect(await response.text()).toBe(`${path}#draft-hikes`)
  },
)
