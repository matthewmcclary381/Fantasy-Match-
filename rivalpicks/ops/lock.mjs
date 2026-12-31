import {closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import net from 'node:net'

const held = new Set()

export function pidAlive(pid) {
  const n = Number(pid)
  if (!Number.isInteger(n) || n <= 0) return false
  try {
    process.kill(n, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

export function readLock(path) {
  if (!existsSync(path)) return null
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (!data || typeof data !== 'object') return {pid: null, stale: true}
    return {...data, stale: !pidAlive(data.pid)}
  } catch {
    return {pid: null, stale: true}
  }
}

export function acquireLock(path, extra = {}) {
  mkdirSync(dirname(path), {recursive: true})
  if (held.has(path)) {
    const err = new Error('RivalPicks supervisor already running (pid ' + process.pid + ')')
    err.code = 'ELOCKED'
    throw err
  }
  const current = readLock(path)
  if (current && !current.stale) {
    const err = new Error('RivalPicks supervisor already running (pid ' + current.pid + ')')
    err.code = 'ELOCKED'
    err.lock = current
    throw err
  }
  if (current?.stale) {
    try { unlinkSync(path) } catch {}
  }
  const payload = JSON.stringify({pid: process.pid, startedAt: Date.now(), ...extra})
  try {
    const fd = openSync(path, 'wx')
    writeFileSync(fd, payload)
    closeSync(fd)
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
    const again = readLock(path)
    if (again && !again.stale) {
      const locked = new Error('RivalPicks supervisor already running (pid ' + again.pid + ')')
      locked.code = 'ELOCKED'
      locked.lock = again
      throw locked
    }
    writeFileSync(path, payload)
  }
  held.add(path)
  return readLock(path)
}

export function releaseLock(path) {
  held.delete(path)
  const current = readLock(path)
  if (current && current.pid === process.pid) {
    try { unlinkSync(path) } catch {}
  }
}

export function portInUse(port, host = '127.0.0.1', timeoutMs = 400) {
  return new Promise(resolve => {
    const socket = net.connect({port, host})
    const done = value => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(timeoutMs)
    socket.on('connect', () => done(true))
    socket.on('timeout', () => done(false))
    socket.on('error', () => done(false))
  })
}

export async function waitForPortFree(port, host = '127.0.0.1', tries = 20, delayMs = 150) {
  for (let i = 0; i < tries; i++) {
    if (!(await portInUse(port, host))) return true
    await new Promise(r => setTimeout(r, delayMs))
  }
  return !(await portInUse(port, host))
}
