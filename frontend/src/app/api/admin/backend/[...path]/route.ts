import { NextResponse } from 'next/server'

import { uploadLimits, uploadSizeMessage } from '@/admin/uploads'
import { BodySizeError, boundedBody } from '@/admin/body'
import { adminConfig } from '@/admin/config'
import messages from '@/admin/messages/en.json'
import { hasSession, validOrigin } from '@/admin/security'
import { serverConfig } from '@/config/server'
import { openapi } from '@/generated/openapi'

export const runtime = 'nodejs'
const methods = new Set(['get', 'post', 'put', 'delete', 'patch'])

async function forward(request: Request, context: { params: Promise<{ path: string[] }> }) {
  if (!(await hasSession())) {
    return NextResponse.json({ error: 'Please sign in again' }, { status: 401 })
  }
  if (request.method !== 'GET' && !validOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 })
  }
  const segments = (await context.params).path
  if (segments.some((segment) => !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(segment))) {
    return new Response(null, { status: 400 })
  }
  const pathname = `/api/${segments.join('/')}`
  const method = request.method.toLowerCase()
  const permitted = Object.entries(openapi.paths).some(([template, operations]) => {
    const pattern =
      '^' + template.replaceAll('.', '\\.').replace(/\{[^}]+\}/g, '[a-zA-Z0-9_-]+') + '$'
    return new RegExp(pattern).test(pathname) && methods.has(method) && method in operations
  })
  if (!permitted || !adminConfig.apiToken) {
    return new Response(null, { status: 404 })
  }
  const headers = new Headers({ Authorization: `Bearer ${adminConfig.apiToken}` })
  if (
    pathname === '/api/admin/api-access/credentials' ||
    pathname === '/api/admin/api-access/events' ||
    /^\/api\/admin\/api-access\/credentials\/[a-f0-9-]{36}\/revoke$/.test(pathname)
  ) {
    headers.set('X-API-Access-Proof', adminConfig.apiAccessProxySecret)
  }
  const contentType = request.headers.get('content-type')
  if (contentType) {
    headers.set('Content-Type', contentType)
  }
  let body: Uint8Array | undefined
  if (request.body !== null && request.method !== 'GET') {
    try {
      let limit
      if (segments[0] === 'hike-imports' || pathname === '/api/track-collections/reviews') {
        limit = uploadLimits.import
      } else if (request.method === 'PATCH' && segments[0] === 'hikes' && segments.length === 2) {
        limit = uploadLimits.hikePatch
      } else if (
        request.method === 'POST' &&
        /^\/api\/(?:hikes|locations)\/[a-zA-Z0-9_-]+\/photos$/.test(pathname)
      ) {
        limit = uploadLimits.photo
      } else {
        limit = uploadLimits.logo
      }

      body = await boundedBody(request, limit)
    } catch (error) {
      if (error instanceof BodySizeError) {
        return NextResponse.json(
          { error: uploadSizeMessage(error.bytes, error.limit) },
          { status: 413 },
        )
      }
      return NextResponse.json({ error: messages.apiErrors.bodyUnreadable }, { status: 400 })
    }
  }
  try {
    const response = await fetch(
      `${serverConfig.apiBaseUrl}${pathname}${new URL(request.url).search}`,
      {
        method: request.method,
        headers,
        cache: 'no-store',
        redirect: 'manual',
        body: body as BodyInit | undefined,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]),
      },
    )
    if (response.status >= 500) {
      process.stderr.write(
        JSON.stringify({
          event: 'admin-api-error',
          method: request.method,
          path: pathname,
          status: response.status,
        }) + '\n',
      )
    }

    return new Response(response.body, {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('content-type') || 'application/json',
        'Cache-Control': 'no-store',
        ...(response.headers.get('content-disposition')
          ? { 'Content-Disposition': response.headers.get('content-disposition') || '' }
          : {}),
        ...(response.headers.get('content-security-policy')
          ? { 'Content-Security-Policy': response.headers.get('content-security-policy') || '' }
          : {}),
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return NextResponse.json({ error: messages.apiErrors.unavailable }, { status: 502 })
  }
}

export const GET = forward
export const POST = forward
export const PUT = forward
export const DELETE = forward
export const PATCH = forward
