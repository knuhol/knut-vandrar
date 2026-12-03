/** @jest-environment node */
import { NextRequest } from 'next/server'

import { GET } from '@/app/api/hikes/[hikeId]/replay/route'
import { serverConfig } from '@/config/server'

const mockReadReplay = jest.fn<Promise<Response>, unknown[]>()
jest.mock('@/api/client', () => ({
  client: {
    '/api/hikes/{hike_id}/tracking-replay': {
      get: (...args: unknown[]) => mockReadReplay(...args),
    },
  },
}))
jest.mock('@/config/server', () => ({ serverConfig: { deploymentEnvironment: 'local' } }))

const hikeId = 'c0d56f9d-98a7-45f1-bc1a-6df42c264bcc'
const at = '2026-09-17T10:30:00Z'

test.each([
  ['local', 'https://workstation.example', 200],
  ['dev', 'http://localhost:3000', 404],
  ['prod', 'http://localhost:3000', 404],
] as const)('historical replay on %s at %s returns %s', async (environment, origin, status) => {
  jest.replaceProperty(serverConfig, 'deploymentEnvironment', environment)
  mockReadReplay.mockReset().mockResolvedValue(Response.json({ start: at }))
  const url = new URL(`/api/hikes/${hikeId}/replay`, origin)
  url.searchParams.set('at', at)
  const request = new NextRequest(url)
  const result = await GET(request, { params: Promise.resolve({ hikeId }) })

  expect(result.status).toBe(status)
  if (environment === 'local') {
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(mockReadReplay).toHaveBeenCalledWith({
      params: { hike_id: hikeId },
      query: { at },
      signal: request.signal,
    })
  } else {
    expect(mockReadReplay).not.toHaveBeenCalled()
  }
})
