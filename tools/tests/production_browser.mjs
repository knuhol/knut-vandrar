/** Exercise the production frontend against an empty, loopback-only hiking collection. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import next from 'next'

const project = process.argv[2]
const root = fileURLToPath(new URL('../..', import.meta.url))
const api = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://fixture.invalid')
  if (request.method === 'GET' && pathname === '/api/hikes/collection') {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end('[]')
  } else {
    response.writeHead(404).end()
  }
})
const http = createServer()
const privateStores = await mkdtemp(path.join(tmpdir(), 'kv-browser-stores-'))
let app
try {
  for (const server of [api, http]) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  const port = http.address().port
  const origin = 'http://127.0.0.1:' + port
  Object.assign(process.env, {
    ADMIN_ORIGIN: origin,
    SITE_URL: origin,
    DEPLOYMENT_ENVIRONMENT: 'local',
    INTERNAL_API_URL: 'http://127.0.0.1:' + api.address().port,
    ADMIN_SESSION_DATABASE: path.join(privateStores, 'sessions.sqlite'),
    DEV_GATE_DATABASE: path.join(privateStores, 'attempts.sqlite'),
    NODE_ENV: 'production',
  })
  app = next({ dir: project, dev: false, hostname: '127.0.0.1', port, httpServer: http })
  await app.prepare()
  http.on('request', app.getRequestHandler())
  const child = spawn(process.execPath, [path.join(root, 'frontend/tests/browser/adminTheme.mjs'), origin], {
    stdio: 'inherit',
  })
  const [code] = await once(child, 'exit')
  process.exitCode = code ?? 1
} finally {
  for (const server of [http, api]) {
    server.close()
    server.closeAllConnections()
  }
  await app?.close()
  await rm(privateStores, { recursive: true, force: true })
}
