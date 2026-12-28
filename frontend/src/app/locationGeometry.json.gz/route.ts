import type { NextRequest } from 'next/server'
import { serverConfig } from '@/config/server'

export async function GET(request: NextRequest) {
  const url = new URL('/api/locations/collection-geometry', serverConfig.apiBaseUrl)
  url.searchParams.set('locale', request.nextUrl.searchParams.get('locale') ?? 'en')
  const response = await fetch(url, { cache: 'no-store', signal: request.signal })
  if (!response.ok || !response.body) {
    return new Response(null, { status: response.status })
  }

  return new Response(response.body.pipeThrough(new CompressionStream('gzip')), {
    headers: { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' },
  })
}
