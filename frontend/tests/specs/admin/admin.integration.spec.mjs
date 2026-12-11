/** @jest-environment node */

import { randomBytes, scryptSync } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'

test('admin authentication, proxy security, uploads, and session lifecycle', async () => {
  const temporary = mkdtempSync(path.join(tmpdir(), 'knut-admin-test-'))
  const password = randomBytes(24).toString('hex')
  const salt = randomBytes(32).toString('hex')
  const token = randomBytes(32).toString('hex')
  let calls = 0
  let bodyBytes = 0
  let lastRequestPath
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
  const svgPolicy = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
  const backend = createServer((request, response) => {
    expect(request.headers.authorization).toBe(`Bearer ${token}`)
    calls++
    bodyBytes = 0
    lastRequestPath = request.url
    request.on('data', (chunk) => {
      bodyBytes += chunk.length
    })
    request.on('end', () => {
      if (request.method === 'DELETE') {
        response.writeHead(204).end()
        return
      }
      if (request.method === 'GET' && request.url === '/api/locations/test-location/logo') {
        response
          .writeHead(200, {
            'Content-Type': 'image/svg+xml',
            'Content-Security-Policy': svgPolicy,
          })
          .end(svg)
        return
      }
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ items: [], total: 0 }))
    })
  })
  const project = path.join(temporary, 'frontend')
  mkdirSync(project)
  for (const entry of [
    'src',
    'public',
    'package.json',
    'tsconfig.json',
    'next.config.mjs',
    'postcss.config.mjs',
    'tailwind.config.mjs',
  ]) {
    cpSync(path.join(process.cwd(), entry), path.join(project, entry), { recursive: true })
  }
  const resolveModule = createRequire(path.join(process.cwd(), 'package.json'))
  const nextRoot = path.dirname(resolveModule.resolve('next/package.json'))
  symlinkSync(path.dirname(nextRoot), path.join(temporary, 'node_modules'), 'dir')
  const launcher = path.join(project, 'adminIntegrationServer.mjs')
  cpSync(path.join(process.cwd(), 'tests/support/adminIntegrationServer.mjs'), launcher)
  let child
  let origin
  let stage = 'starting backend'
  // Next also compiles the admin page on its first request in a cold dev server.
  const startup = AbortSignal.timeout(75_000)
  let serverOutput = ''
  async function call(route, method = 'GET', body, cookie, requestOrigin = origin) {
    stage = `checking ${method} ${route}`
    return fetch(`${origin}${route}`, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        Origin: requestOrigin,
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    })
  }
  try {
    backend.listen(0, '127.0.0.1')
    await once(backend, 'listening', { signal: startup })
    stage = 'preparing frontend'
    child = fork(launcher, {
      cwd: project,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        PATH: process.env.PATH,
        ADMIN_PASSWORD_HASH: `scrypt:${salt}:${scryptSync(password, salt, 64).toString('hex')}`,
        API_WRITE_TOKEN: token,
        ADMIN_SESSION_DATABASE: path.join(temporary, 'sessions.sqlite'),
        INTERNAL_API_URL: `http://127.0.0.1:${backend.address().port}`,
        NEXT_PUBLIC_API_URL: 'http://127.0.0.1:1',
        NEXT_TELEMETRY_DISABLED: '1',
        NODE_ENV: 'development',
      },
    })
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        serverOutput = (serverOutput + chunk).slice(-6000)
      })
    }
    const [{ port }] = await Promise.race([
      once(child, 'message', { signal: startup }),
      once(child, 'exit', { signal: startup }).then(([code, signal]) => {
        throw new Error(`Frontend exited with code ${code}, signal ${signal}.`)
      }),
    ])
    origin = `http://127.0.0.1:${port}`
    stage = 'warming the admin page, auth handler, and backend proxy'
    const [pageReady, authReady, proxyReady] = await Promise.all([
      fetch(origin + '/admin', { signal: startup }),
      fetch(origin + '/api/admin/auth', { signal: startup }),
      fetch(origin + '/api/admin/backend/hikes', { signal: startup }),
    ])
    if (!pageReady.ok || !(await pageReady.text()).includes('type="password"')) {
      throw new Error(
        `Admin page readiness returned HTTP ${pageReady.status} without the sign-in form.`,
      )
    }
    if (!authReady.ok || (await authReady.json()).authenticated !== false) {
      throw new Error(`Auth readiness returned unexpected HTTP ${authReady.status}.`)
    }
    if (proxyReady.status !== 401) {
      throw new Error(`Unauthenticated proxy readiness returned HTTP ${proxyReady.status}.`)
    }
    await proxyReady.body?.cancel()
    const anonymous = await call('/api/admin/auth')
    expect(await anonymous.json()).toEqual({ authenticated: false })
    expect(anonymous.headers.get('cache-control')).toBe('no-store')
    expect((await call('/api/admin/backend/hikes')).status).toBe(401)
    expect((await call('/api/admin/backend/admin-listings/hikes')).status).toBe(401)
    expect(
      (await call('/api/admin/backend/hikes', 'GET', undefined, 'admin_session=malformed')).status,
    ).toBe(401)
    expect(
      (await call('/api/admin/auth', 'POST', { password }, undefined, 'https://evil.example'))
        .status,
    ).toBe(403)
    expect((await call('/api/admin/auth', 'POST', { password: 'wrong' })).status).toBe(401)
    const login = await call('/api/admin/auth', 'POST', { password })
    expect(login.status).toBe(200)
    const cookieHeader = login.headers.get('set-cookie')
    expect(cookieHeader).toMatch(/HttpOnly/i)
    expect(cookieHeader).toMatch(/SameSite=strict/i)
    const cookie = cookieHeader.split(';')[0]
    expect(await (await call('/api/admin/auth', 'GET', undefined, cookie)).json()).toEqual({
      authenticated: true,
    })
    // A cross-origin logout must not revoke the session
    expect(
      (await call('/api/admin/auth', 'DELETE', undefined, cookie, 'https://evil.example')).status,
    ).toBe(403)
    expect((await call('/api/admin/backend/hikes', 'GET', undefined, cookie)).status).toBe(200)
    expect(calls).toBe(1)
    const listing = await call(
      '/api/admin/backend/admin-listings/hikes?q=test',
      'GET',
      undefined,
      cookie,
    )
    expect(listing.status).toBe(200)
    expect(await listing.json()).toEqual({ items: [], total: 0 })
    expect(lastRequestPath).toBe('/api/admin-listings/hikes?q=test')
    const uploadHeaders = {
      Origin: origin,
      Cookie: cookie,
      'Content-Type': 'application/octet-stream',
    }
    function upload(route, method, body) {
      stage = `uploading ${body.byteLength} bytes with ${method} ${route}`
      return new Promise((resolve, reject) => {
        // A size rejection can arrive while a request is still writing. Give each
        // upload its own connection and require a complete HTTP response.
        const outgoing = httpRequest(origin + route, {
          agent: false,
          method,
          headers: { ...uploadHeaders, 'Content-Length': body.byteLength },
        })
        let receivedResponse = false
        let offset = 0
        function writeNext(error) {
          if (error) {
            reject(error)
            return
          }
          if (receivedResponse) {
            return
          }
          if (offset === body.byteLength) {
            outgoing.end()
            return
          }
          const chunk = body.subarray(offset, offset + outgoing.writableHighWaterMark)
          offset += chunk.byteLength
          outgoing.write(chunk, writeNext)
        }
        outgoing.once('error', reject)
        outgoing.once('response', (response) => {
          receivedResponse = true
          response.once('error', reject)
          response.once('end', () => {
            outgoing.destroy()
            resolve(response.statusCode)
          })
          response.resume()
        })
        writeNext()
      })
    }
    const photoStatus = await upload(
      '/api/admin/backend/hikes/test-hike/photos',
      'POST',
      new Uint8Array(6_000_000),
    )
    // Gallery uploads accept photos larger than 5 MiB
    expect(photoStatus).toBe(200)
    expect(bodyBytes).toBe(6_000_000)
    const coverPath = '/api/admin/backend/hikes/test-hike/photos/cover'
    const selection = { photo_id: 'photo-id', expected: null }
    const selectedCover = await call(coverPath, 'PUT', selection, cookie)
    expect(selectedCover.status).toBe(200)
    expect(lastRequestPath).toBe('/api/hikes/test-hike/photos/cover')
    expect(bodyBytes).toBe(Buffer.byteLength(JSON.stringify(selection)))
    const removal = await call(coverPath, 'PUT', { photo_id: null, expected: 'photo-id' }, cookie)
    expect(removal.status).toBe(200)
    const retiredUpload = await call(
      '/api/admin/backend/hikes/test-hike/cover-image',
      'PUT',
      {},
      cookie,
    )
    expect(retiredUpload.status).toBe(404)
    const callsBeforeOversized = calls
    const logoStatus = await upload(
      '/api/admin/backend/locations/test-location/logo',
      'PUT',
      new Uint8Array(6_000_000),
    )
    // Logos retain their existing size limit
    expect(logoStatus).toBe(413)
    const oversizedStatus = await upload(
      '/api/admin/backend/hikes/test-hike/photos',
      'POST',
      new Uint8Array(25_000_001),
    )
    // Gallery uploads enforce the 25 MB limit
    expect(oversizedStatus).toBe(413)
    // Rejected uploads must not reach the backend
    expect(calls).toBe(callsBeforeOversized)
    const logo = await call(
      '/api/admin/backend/locations/test-location/logo',
      'GET',
      undefined,
      cookie,
    )
    expect(logo.headers.get('content-type')).toBe('image/svg+xml')
    expect(logo.headers.get('content-security-policy')).toBe(svgPolicy)
    expect(await logo.text()).toBe(svg)
    expect(
      (await call('/api/admin/backend/hikes', 'POST', {}, cookie, 'https://evil.example')).status,
    ).toBe(403)
    expect((await call('/api/admin/backend/not-an-api', 'GET', undefined, cookie)).status).toBe(404)
    const page = await call('/admin', 'GET', undefined, cookie)
    expect(page.status).toBe(200)
    const html = await page.text()
    // Permanent token must never appear in HTML
    expect(html.includes(token)).toBe(false)
    // Password must never appear in HTML
    expect(html.includes(password)).toBe(false)
    // Admin must render
    expect(html).toContain('Knut vandrar')
    expect(html).toContain('href="/admin/hikes/new"')
    for (const route of [
      '/admin/hikes/example',
      '/admin/settings',
      '/admin/track-collections',
      '/admin/track-collections/example',
      '/admin/translations',
    ]) {
      const anonymousPage = await call(route)
      expect(await anonymousPage.text()).toContain('type="password"')
      const authenticated = await call(route, 'GET', undefined, cookie)
      expect(authenticated.status).toBe(200)
      expect(await authenticated.text()).toContain('Admin sections')
    }
    expect(
      (await call('/admin/track-collections/reviews/example', 'GET', undefined, cookie)).status,
    ).toBe(404)
    expect((await call('/admin/unknown', 'GET', undefined, cookie)).status).toBe(404)
    for (const route of [
      '/admin/photos/new',
      '/admin/achievements/new',
      '/admin/hikes/example/photos/record',
      '/admin/hikes/example/achievements/record',
    ]) {
      expect((await call(route, 'GET', undefined, cookie)).status).toBe(404)
    }
    expect((await call('/api/admin/auth', 'DELETE', undefined, cookie)).status).toBe(200)
    expect((await call('/api/admin/backend/hikes', 'GET', undefined, cookie)).status).toBe(401)
    const second = await call('/api/admin/auth', 'POST', { password })
    const secondCookie = second.headers.get('set-cookie').split(';')[0]
    const database = new DatabaseSync(path.join(temporary, 'sessions.sqlite'))
    database.exec('UPDATE sessions SET expires = 0')
    expect((await call('/api/admin/backend/hikes', 'GET', undefined, secondCookie)).status).toBe(
      401,
    )
    database.close()
    for (let attempt = 0; attempt < 7; attempt++) {
      await call('/api/admin/auth', 'POST', { password: 'wrong' })
    }
    const rateLimited = await call('/api/admin/auth', 'POST', { password })
    expect(rateLimited.status).toBe(429)
    expect(rateLimited.headers.get('retry-after')).toBe('900')
  } catch (error) {
    throw new Error(
      `Admin integration failed while ${stage}: ${error.message}.\n${serverOutput
        .replaceAll(password, '[redacted]')
        .replaceAll(token, '[redacted]')
        .replace(/scrypt:[a-f0-9]+:[a-f0-9]+/g, '[redacted]')}`,
      { cause: error },
    )
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit')
      child.kill('SIGTERM')
      await stopped
    }
    if (backend.listening) {
      await new Promise((resolve, reject) => {
        backend.close((error) => {
          if (error) {
            reject(error)
          } else {
            resolve()
          }
        })
        backend.closeAllConnections()
      })
    }
    rmSync(temporary, { recursive: true, force: true })
  }
}, 180_000)
