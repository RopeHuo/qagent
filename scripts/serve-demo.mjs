import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/demo-app',
)
const port = Number(process.env.PORT ?? 4173)

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
    const filePath = path.join(root, pathname)
    const relative = path.relative(root, filePath)

    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      response.writeHead(403)
      response.end('forbidden')
      return
    }

    let body
    try {
      body = await readFile(filePath)
    } catch {
      body = await readFile(path.join(root, 'index.html'))
    }

    response.writeHead(200, {
      'content-type': contentTypes[path.extname(filePath)] ?? 'application/octet-stream',
    })
    response.end(body)
  } catch (error) {
    response.writeHead(500)
    response.end(String(error))
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`demo app: http://127.0.0.1:${port}`)
})
