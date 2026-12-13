/** @jest-environment node */
import { NextRequest } from 'next/server'

import { GET } from '@/app/api/hikes/[hikeId]/replay/route'
import { serverConfig } from '@/config/server'

const mockAdminApiHeaders = jest.fn<
  Promise<{ Authorization: `Bearer ${string}` } | undefined>,
  []
>()
const mockReadReplay = jest.fn<Promise<Response>, unknown[]>()
jest.mock('@/api/client', () => ({
  adminApiHeaders: () => mockAdminApiHeaders(),
  client: {
    '/api/hikes/{hike_id}/tracking-replay': {
      get: (...args: unknown[]) => mockReadReplay(...args),
    },
  },
}))
jest.mock('@/config/server', () => ({ serverConfig: { deploymentEnvironment: 'local' } }))

const HIKE_ID = 'c0d56f9d-98a7-45f1-bc1a-6df42c264bcc'
const AT = '2026-09-17T10:30:00Z'

test.each([
  ['local', 'https://workstation.example', 200],
  ['local', 'https://workstation.example', 401],
  ['dev', 'http://localhost:3000', 404],
  ['prod', 'http://localhost:3000', 404],
] as const)('historical replay on %s at %s returns %s', async (environment, origin, status) => {
  jest.replaceProperty(serverConfig, 'deploymentEnvironment', environment)
  const headers = { Authorization: 'Bearer fixture' } as const
  mockAdminApiHeaders.mockResolvedValue(status === 200 ? headers : undefined)
  mockReadReplay.mockReset().mockResolvedValue(Response.json({ start: AT }))
  const url = new URL(`/api/hikes/${HIKE_ID}/replay`, origin)
  url.searchParams.set('at', AT)
  const request = new NextRequest(url)
  const result = await GET(request, { params: Promise.resolve({ hikeId: HIKE_ID }) })

  expect(result.status).toBe(status)
  if (status === 200) {
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(mockReadReplay).toHaveBeenCalledWith({
      headers,
      params: { hike_id: HIKE_ID },
      query: { at: AT },
      signal: request.signal,
    })
  } else {
    expect(mockReadReplay).not.toHaveBeenCalled()
  }
})
