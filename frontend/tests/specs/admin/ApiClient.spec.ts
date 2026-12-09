/** @jest-environment node */
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'

afterEach(() => jest.restoreAllMocks())

test.each([
  [500, 'Internal Server Error', 'text/plain', messages.apiErrors.server],
  [502, '<p>Bad Gateway</p>', 'text/html', messages.apiErrors.unavailable],
  [404, '', 'text/plain', 'The request could not be completed (HTTP 404).'],
  [413, 'Payload too large', 'text/plain', messages.apiErrors.oversized],
])('classifies a non-JSON HTTP %s response', async (status, body, type, message) => {
  jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(new Response(body, { status, headers: { 'Content-Type': type } }))
  await expect(api('hikes')).rejects.toMatchObject({ status, message })
})

test('keeps actionable structured validation and size messages', async () => {
  const request = jest.spyOn(global, 'fetch')
  request.mockResolvedValueOnce(
    Response.json(
      {
        detail: [{ loc: ['body', 'track_collection_id'], msg: 'Select a published replacement.' }],
      },
      { status: 422 },
    ),
  )
  request.mockResolvedValueOnce(
    Response.json({ error: 'The upload is 6 bytes. The limit is 5 bytes.' }, { status: 413 }),
  )
  await expect(api('hikes')).rejects.toMatchObject({
    status: 422,
    issues: [{ path: ['track_collection_id'], message: 'Select a published replacement.' }],
  })
  await expect(api('hikes')).rejects.toMatchObject({
    status: 413,
    message: 'The upload is 6 bytes. The limit is 5 bytes.',
  })
})

test('distinguishes a network failure from a malformed success', async () => {
  const request = jest.spyOn(global, 'fetch')
  request.mockRejectedValueOnce(new TypeError('fetch failed'))
  request.mockResolvedValueOnce(new Response('<p>Unexpected</p>'))
  await expect(api('hikes')).rejects.toMatchObject({
    status: 0,
    message: messages.apiErrors.network,
  })
  await expect(api('hikes')).rejects.toMatchObject({
    status: 200,
    message: messages.apiErrors.unexpectedResponse,
  })
})
