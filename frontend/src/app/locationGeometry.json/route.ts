import type { NextRequest } from 'next/server'
import { serverConfig } from '@/config/server'

export async function GET(request: NextRequest) {
  const url = new URL('/api/locations/collection-geometry', serverConfig.apiBaseUrl)
  url.searchParams.set('locale', request.nextUrl.searchParams.get('locale') ?? 'en')
  const response = await fetch(url, { cache: 'no-store', signal: request.signal })
  if (!response.ok) {
    return new Response(null, { status: response.status })
  }

  return new Response(response.body, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
