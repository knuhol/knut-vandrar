import 'server-only'

import { createClient, type NormalizeOAS } from 'fets'

import { hasSession } from '@/admin/security'
import { adminConfig } from '@/admin/config'
import { serverConfig } from '@/config/server'
import type { openapi } from '@/generated/openapi'

export async function adminApiHeaders() {
  if (!adminConfig.apiToken || !(await hasSession())) {
    return undefined
  }
  return { Authorization: `Bearer ${adminConfig.apiToken}` as const }
}

export async function viewerFetch(input: string, init?: RequestInit) {
  const url = new URL(input)
  if (
    url.origin === new URL(serverConfig.apiBaseUrl).origin &&
    /^\/api\/(hikes|locations|achievements|photos)(?:\/|$)/.test(url.pathname)
  ) {
    const adminHeaders = await adminApiHeaders()
    if (adminHeaders) {
      const headers = new Headers(init?.headers)
      headers.set('Authorization', adminHeaders.Authorization)

      return fetch(input, { ...init, headers, cache: 'no-store' })
    }
  }

  return fetch(input, init)
}

export const client = createClient<NormalizeOAS<typeof openapi>>({
  endpoint: serverConfig.apiBaseUrl,
  fetchFn: viewerFetch,
  globalParams: { cache: 'no-store' },
})
