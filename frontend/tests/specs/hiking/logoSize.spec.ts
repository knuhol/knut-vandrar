/** @jest-environment node */
import { viewerFetch } from '@/api/client'
import { logoSize } from '@/hiking/logoSize'

jest.mock('server-only', () => ({}))
jest.mock('@/config/server', () => ({ serverConfig: { apiBaseUrl: 'https://api.example.test' } }))
jest.mock('@/api/client', () => ({ viewerFetch: jest.fn() }))
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }))

const mark = '<circle cx="50" cy="50" r="50"/>'
const letters = Array.from(
  { length: 10 },
  (_, index) => `<path d="M${String(108 + index * 30)} 30h12v30h10v10h-22Z"/>`,
).join('')
const pair = '<rect width="80" height="100"/><path d="M110 15h290v25H110ZM110 60h265v25H110Z"/>'

function response(svg: string) {
  return new Response(svg, {
    headers: {
      'content-type': 'image/svg+xml',
      'content-length': String(Buffer.byteLength(svg)),
      etag: '"original"',
    },
  })
}

function measure(art: string, view = '0 0 400 100', attributes = '') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" ${attributes}>${art}</svg>`
  jest.spyOn(global, 'fetch').mockResolvedValue(response(svg))

  return logoSize('location', 'original', false)
}

test.each([60, 100, 140])('emblems use canvas proportions at width %i', async (width) => {
  const view = `0 0 ${String(width)} 100`
  expect(await measure(mark, view)).toEqual(
    await measure('<rect width="100%" height="100%"/>', view),
  )
  expect((await measure(mark, view))?.factor).toBeCloseTo((178 / 180) * Math.cbrt(width / 100))
})

test('lettering survives illustration, colour, origin, scale and unit changes', async () => {
  const art = mark + letters
  const expected = await measure(art)
  expect(expected?.factor).toBeCloseTo((27.85 / 180) * 10)
  expect(await measure(art, '0 0 400 100', 'fill="white" width="40mm" height="10mm"')).toEqual(
    expected,
  )
  expect(
    await measure(
      `<g transform="translate(-60 20) scale(3)" fill="blue">${art}</g>`,
      '-60 20 1200 300',
      'width="800" height="200"',
    ),
  ).toEqual(expected)
  expect((await measure(letters, '108 30 292 40'))?.factor).toBeCloseTo((27.85 / 180) * 7.3)
})

test('repeated two-line signatures keep their symbol height', async () => {
  expect((await measure(pair))?.factor).toBeCloseTo((74 / 180) * 4)
  const stack = pair + `<g transform="translate(0 120)">${pair}</g>`
  expect((await measure(stack, '0 0 440 220'))?.factor).toBeCloseTo((74 / 180) * 4.4)
})

test.each([
  '<rect x="140" y="35" width="120" height="30"/>',
  '<text x="0" y="50">Unknown font</text>',
  '<path d="M0 0h400v30H0ZM0 70h400v30H0Z"/>',
  '<rect width="400" height="100"/>',
  '',
])('ambiguous artwork uses the canvas fallback for %s', async (art) => {
  expect((await measure(art))?.factor).toBeCloseTo((178 / 180) * Math.cbrt(4))
})

test('draft requests use the viewer and support the stored namespace prefix', async () => {
  const anonymous = jest.spyOn(global, 'fetch')
  jest
    .mocked(viewerFetch)
    .mockResolvedValue(
      response(
        '<ns0:svg xmlns:ns0="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><ns0:circle r="1"/></ns0:svg>',
      ),
    )
  expect((await logoSize('location', 'original', true))?.ratio).toBe(1)
  expect(viewerFetch).toHaveBeenCalledWith(
    'https://api.example.test/api/locations/location/logo',
    expect.objectContaining({ cache: 'no-store', redirect: 'error' }),
  )
  expect(anonymous).not.toHaveBeenCalled()
})

test('missing, replaced, inaccessible and malformed logos leave the CSS slot intact', async () => {
  const request = jest.spyOn(global, 'fetch')
  expect(await logoSize('location', null, false)).toBeNull()
  expect(request).not.toHaveBeenCalled()
  request
    .mockResolvedValueOnce(response('<svg width="20" height="20"/>'))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockRejectedValueOnce(new Error('timeout'))
  for (const revision of ['previous', 'original', 'original']) {
    expect(await logoSize('location', revision, false)).toBeNull()
  }
  expect(await measure(mark, '0 0 1000 2')).toBeNull()
  expect(await measure(mark, 'bogus')).toBeNull()
})
