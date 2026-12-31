import {createServer} from 'node:http'
import {readFileSync, existsSync} from 'node:fs'
import {extname, join} from 'node:path'
import {isLocalRequest, requestToken, tokenOk} from './token.mjs'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
}

export function createOpsServer({
  host = '127.0.0.1',
  port = 4288,
  token,
  uiDir,
  getStatus,
  onAction,
  log
} = {}) {
  const server = createServer(async (req, res) => {
    const deny = (code, msg) => {
      res.writeHead(code, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
      res.end(JSON.stringify({error: msg}))
    }
    if (!isLocalRequest(req)) return deny(403, 'RivalOps is localhost-only')
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    try {
      if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/ops/health')) {
        res.writeHead(200, {'Content-Type': 'application/json'})
        return res.end(JSON.stringify(getStatus()))
      }
      if (req.method === 'GET' && url.pathname === '/ops/token') {
        // Local dashboard bootstrap. Bound to 127.0.0.1; still useless off-box.
        res.writeHead(200, {'Content-Type': 'application/json'})
        return res.end(JSON.stringify({token}))
      }
      if (req.method === 'POST' && url.pathname === '/ops/action') {
        if (!tokenOk(token, requestToken(req))) return deny(401, 'Missing or invalid control token')
        const origin = req.headers.origin
        if (origin && origin !== 'http://127.0.0.1:' + port && origin !== 'http://localhost:' + port) {
          return deny(403, 'Invalid origin')
        }
        let buf = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          buf += chunk
          if (buf.length > 4000) return deny(400, 'Request too large')
        }
        const body = buf ? JSON.parse(buf) : {}
        const result = await onAction(body)
        res.writeHead(200, {'Content-Type': 'application/json'})
        return res.end(JSON.stringify(result))
      }
      if (req.method === 'GET') {
        const name = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
        if (!/^[\w.-]+$/.test(name)) return deny(404, 'Not found')
        const file = join(uiDir, name)
        if (!existsSync(file)) return deny(404, 'Not found')
        res.writeHead(200, {'Content-Type': TYPES[extname(file)] || 'application/octet-stream'})
        return res.end(readFileSync(file))
      }
      return deny(404, 'Not found')
    } catch (err) {
      log?.error('ops http error', {error: err.message})
      if (!res.headersSent) deny(500, 'Request failed')
    }
  })
  return {
    server,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => resolve(server.address()))
      })
    },
    close() {
      return new Promise(resolve => server.close(() => resolve()))
    }
  }
}
