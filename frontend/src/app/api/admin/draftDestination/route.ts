import { hasLocale } from 'next-intl'
import { NextResponse, type NextRequest } from 'next/server'

import { adminApiHeaders, client } from '@/api/client'
import { DRAFT_HIKES_SECTION_ID } from '@/hiking/collection'
import { getPathname } from '@/i18n/navigation'
import { routing } from '@/i18n/routing'

const headers = { 'Cache-Control': 'private, no-store' }

export async function GET(request: NextRequest) {
  if (!(await adminApiHeaders())) {
    return new NextResponse(null, { status: 204, headers })
  }

  const preferred =
    request.nextUrl.searchParams.get('locale') ?? request.cookies.get('NEXT_LOCALE')?.value
  const locale = hasLocale(routing.locales, preferred) ? preferred : routing.defaultLocale
  if (request.nextUrl.searchParams.has('locations')) {
    const response = await client['/api/locations'].get({ query: { locale, limit: 1 } })
    if (!response.ok) {
      return new NextResponse(null, { status: 502, headers })
    }
    const { items } = await response.json()
    if (items.at(0)?.published !== false) {
      return new NextResponse(null, { status: 204, headers })
    }

    return new NextResponse(`${getPathname({ locale, href: '/locations' })}#draft-locations`, {
      headers,
    })
  }
  // The localized hike list puts drafts first for an authenticated viewer.
  const response = await client['/api/hikes'].get({ query: { locale, limit: 1 } })
  if (!response.ok) {
    return new NextResponse(null, { status: 502, headers })
  }
  const { items } = await response.json()
  if (items.at(0)?.published !== false) {
    return new NextResponse(null, { status: 204, headers })
  }

  const path = getPathname({ locale, href: '/hikes' })

  return new NextResponse(`${path}#${DRAFT_HIKES_SECTION_ID}`, { headers })
}
