/** Terminate fixture TLS without replacing the production image's HTTP server. */
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { request } from 'node:http'
import { createServer } from 'node:https'

export async function serve(origin, upstream) {
  const options = {
    cert: await readFile(process.env.VISUAL_CERT),
    key: await readFile(process.env.VISUAL_KEY),
  }
  const server = createServer(options, (incoming, outgoing) => {
    const start = performance.now()
    const forward = request(
      upstream,
      {
        method: incoming.method,
        path: incoming.url,
        headers: { ...incoming.headers, 'x-forwarded-proto': 'https' },
      },
      (response) => {
        outgoing.writeHead(response.statusCode, {
          ...response.headers,
          'server-timing': 'fixture-ssr;dur=' + (performance.now() - start).toFixed(1),
        })
        response.pipe(outgoing)
      },
    )
    forward.on('error', (error) => outgoing.destroy(error))
    outgoing.on('close', () => forward.destroy())
    incoming.pipe(forward)
  })
  server.listen(Number(new URL(origin).port), '127.0.0.1')
  await once(server, 'listening')
  return server
}
