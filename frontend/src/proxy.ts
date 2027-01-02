import createMiddleware from 'next-intl/middleware'
import { type NextRequest, NextResponse } from 'next/server'

import { routing } from './i18n/routing'
import { deploymentEnvironment } from './config/deployment.mjs'

const internationalize = createMiddleware(routing)

export default function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/analytics/opt-out') {
    const response = NextResponse.next()
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    response.headers.set('Cache-Control', 'private, no-store')

    return response
  }

  const response = internationalize(request)
  if (deploymentEnvironment() !== 'prod') {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }

  return response
}
export const config = { matcher: ['/((?!admin(?:/|$)|preview(?:/|$)|api|_next|brand|.*\\..*).*)'] }
