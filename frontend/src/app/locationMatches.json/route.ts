import type { NextRequest } from 'next/server'
import { serverConfig } from '@/config/server'
import type { Destination } from '@/api/locations'

// Keep the large route coordinates, photo records and associated hikes on the server
// when only the results of a filter change are needed. Never forward a viewer session.
export async function GET(request: NextRequest) {
  // The backend directory supports more criteria than public discovery.
  if (request.nextUrl.searchParams.has('country') || request.nextUrl.searchParams.has('kind')) {
    return new Response(null, { status: 400 })
  }
  const url = new URL('/api/locations/collection', serverConfig.apiBaseUrl)
  url.search = request.nextUrl.search
  const response = await fetch(url, { cache: 'no-store', signal: request.signal })
  if (!response.ok) {
    return new Response(null, { status: response.status })
  }
  const entries = (await response.json()) as Destination[]

  return Response.json(
    entries
      .filter((item) => !item.matches)
      .map(({ location, failures }) => ({ id: location.id, failures })),
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
