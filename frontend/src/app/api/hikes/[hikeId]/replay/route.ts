import type { NextRequest } from 'next/server'

import { adminApiHeaders, client } from '@/api/client'
import { serverConfig } from '@/config/server'

export async function GET(request: NextRequest, context: { params: Promise<{ hikeId: string }> }) {
  if (serverConfig.deploymentEnvironment !== 'local') {
    return new Response(null, { status: 404 })
  }

  const headers = await adminApiHeaders()
  if (!headers) {
    return new Response(null, { status: 401 })
  }

  const { hikeId } = await context.params
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(hikeId)) {
    return new Response(null, { status: 404 })
  }
  const at = request.nextUrl.searchParams.get('at') ?? undefined
  const locale = request.nextUrl.searchParams.get('locale') ?? undefined
  const response = await client['/api/hikes/{hike_id}/tracking-replay'].get({
    headers,
    params: { hike_id: hikeId },
    query: { at, locale },
    signal: request.signal,
  })

  return new Response(response.body, {
    status: response.status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
    },
  })
}
