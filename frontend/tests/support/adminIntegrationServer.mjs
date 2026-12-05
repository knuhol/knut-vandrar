import { once } from 'node:events'
import { createServer } from 'node:http'
import next from 'next'

const server = createServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
process.env.ADMIN_ORIGIN = `http://127.0.0.1:${port}`
const app = next({ dev: true, webpack: true, hostname: '127.0.0.1', port, httpServer: server })
await app.prepare()
const handler = app.getRequestHandler()
server.on('request', (request, response) => {
  void handler(request, response)
})
process.send({ port })
