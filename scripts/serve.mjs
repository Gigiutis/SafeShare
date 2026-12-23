import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const port = Number(process.env.PORT || 4173)
const types = {
  'index.html': 'text/html; charset=utf-8', 'sw.js': 'text/javascript',
  'app.webmanifest': 'application/manifest+json', 'icon-192.png': 'image/png',
  'icon-512.png': 'image/png', 'NOTICES.txt': 'text/plain; charset=utf-8',
}
const server = createServer(async (request, response) => {
  const name = request.url === '/' ? 'index.html' : request.url.slice(1)
  if (!Object.hasOwn(types, name) || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end()
    return
  }
  try {
    const file = await readFile(new URL('../dist/' + name, import.meta.url))
    response.writeHead(200, {
      'Content-Type': types[name], 'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer', 'Content-Length': file.length,
    })
    response.end(request.method === 'HEAD' ? undefined : file)
  } catch {
    response.writeHead(503).end('Run npm run build first.')
  }
})
server.listen(port, '127.0.0.1', () => console.log('SafeShare at http://127.0.0.1:' + port))
