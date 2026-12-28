import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { serverConfig } from '@/config/server'

export async function GET(request: NextRequest) {
  const url = new URL('/api/locations/collection-geometry', serverConfig.apiBaseUrl)
  url.searchParams.set('locale', request.nextUrl.searchParams.get('locale') ?? 'en')
  const response = await fetch(url, { cache: 'no-store', signal: request.signal })
  if (!response.ok || !response.body) {
    return new Response(null, { status: response.status })
  }

  const geometry = await response.arrayBuffer()
  const digest = createHash('sha256').update(new Uint8Array(geometry)).digest('base64url')
  const etag = `W/"${digest}"`
  // Recheck the public collection before reusing a browser's copy.
  const headers = { 'Cache-Control': 'private, no-cache', ETag: etag }
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers })
  }

  return new Response(new Blob([geometry]).stream().pipeThrough(new CompressionStream('gzip')), {
    headers: { ...headers, 'Content-Type': 'application/gzip' },
  })
}
