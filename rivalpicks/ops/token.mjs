import {randomBytes, timingSafeEqual} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname} from 'node:path'

export function loadOrCreateToken(path) {
  mkdirSync(dirname(path), {recursive: true})
  if (existsSync(path)) {
    const token = readFileSync(path, 'utf8').trim()
    if (/^[a-f0-9]{64}$/.test(token)) return token
  }
  const token = randomBytes(32).toString('hex')
  writeFileSync(path, token, {mode: 0o600})
  return token
}

export function tokenOk(expected, given) {
  if (typeof expected !== 'string' || typeof given !== 'string') return false
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function requestToken(req) {
  const header = req.headers['x-rivalops-token']
  if (typeof header === 'string' && header) return header.trim()
  const auth = req.headers.authorization || ''
  const bearer = auth.match(/^Bearer\s+([a-f0-9]+)$/i)
  return bearer ? bearer[1] : ''
}

export function isLocalRequest(req) {
  const ip = req.socket.remoteAddress || ''
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}
