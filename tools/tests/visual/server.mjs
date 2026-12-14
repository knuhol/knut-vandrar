/** Production HTTPS with a private fixture clock and a fresh editor identity. */
import { randomBytes, scryptSync } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:https'
import { createRequire } from 'node:module'
import path from 'node:path'
import { mock } from 'node:test'

const [workspace, snapshotTime] = process.argv.slice(2)
// Advance from a fixed epoch so the server can expire its own short-lived request deadlines.
mock.timers.enable({ apis: ['Date'], now: Date.parse(snapshotTime) })
const advance = setInterval(() => mock.timers.tick(100), 100)
advance.unref()
const project = path.join(workspace, 'frontend')
const require = createRequire(path.join(project, 'package.json'))
const server = createServer({
  cert: await readFile(process.env.VISUAL_CERT),
  key: await readFile(process.env.VISUAL_KEY),
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
const origin = 'https://127.0.0.1:' + port
const password = randomBytes(32).toString('hex')
const salt = randomBytes(16).toString('hex')
Object.assign(process.env, {
  SITE_URL: origin,
  ADMIN_ORIGIN: origin,
  DEPLOYMENT_ENVIRONMENT: 'local',
  ADMIN_PASSWORD_HASH: 'scrypt:' + salt + ':' + scryptSync(password, salt, 64).toString('hex'),
  ADMIN_SESSION_DATABASE: path.join(workspace, 'sessions.sqlite'),
  DEV_GATE_DATABASE: path.join(workspace, 'preview.sqlite'),
})
const next = require('next')
const app = next({ dir: project, dev: false, hostname: '127.0.0.1', port, httpServer: server })
try {
  await app.prepare()
  const handle = app.getRequestHandler()
  server.on('request', (request, response) => {
    const start = performance.now()
    const writeHead = response.writeHead
    response.writeHead = function (...args) {
      this.appendHeader('Server-Timing', 'fixture-ssr;dur=' + (performance.now() - start).toFixed(1))
      return writeHead.apply(this, args)
    }
    return handle(request, response)
  })
  process.send({ origin, password })
  await once(process, 'disconnect')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  clearInterval(advance)
  mock.timers.reset()
  server.close()
  server.closeAllConnections()
  await app.close()
}
