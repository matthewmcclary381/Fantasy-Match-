import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {writeFileSync, mkdirSync, readFileSync, existsSync} from 'node:fs'
import {dirname} from 'node:path'
import {gateway, checkRoute, describeError} from '../share.mjs'
import {cloudflaredBin} from './config.mjs'
import {backoffMs} from './backoff.mjs'

export function parseTunnelUrl(text) {
  const match = String(text).match(/https:\/\/([a-z0-9-]+\.trycloudflare\.com)\b/i)
  return match ? match[1].toLowerCase() : ''
}

export function shareLink(host, key) {
  if (!host || !key) return ''
  return 'https://' + host + '/?pass=' + key
}

export function readShareState(path) {
  if (!existsSync(path)) return null
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
}

export function createTunnel({appPort, sharePath, log, spawnImpl = spawn, enabled = true} = {}) {
  const state = {
    name: 'tunnel',
    enabled,
    desired: false,
    status: 'stopped',
    host: '',
    key: '',
    probe: '',
    url: '',
    verified: false,
    lastError: '',
    restarts: 0,
    attempt: 0,
    pid: null
  }
  let proxy = null
  let child = null
  let timer = null
  let access = {}
  let stopping = false

  function persist() {
    mkdirSync(dirname(sharePath), {recursive: true})
    writeFileSync(sharePath, JSON.stringify({
      host: state.host,
      url: state.url,
      verified: state.verified,
      updatedAt: Date.now()
    }, null, 2))
  }

  function snapshot() {
    return {...state, pid: child?.pid || null}
  }

  function scheduleRetry(reason) {
    state.lastError = reason
    state.status = 'restarting'
    state.attempt += 1
    state.restarts += 1
    const delay = backoffMs(state.attempt - 1, {baseMs: 2000, maxMs: 60_000})
    log?.warn('tunnel retry', {reason, delay})
    timer = setTimeout(() => {
      timer = null
      if (state.desired && !stopping) start().catch(err => scheduleRetry(err.message))
    }, delay)
  }

  async function startProxy() {
    access = {
      host: '',
      key: randomBytes(24).toString('hex'),
      probe: randomBytes(16).toString('hex')
    }
    proxy = gateway(appPort, access).listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    return proxy.address().port
  }

  function stopChild() {
    if (child) {
      try { child.kill() } catch {}
      child = null
    }
    state.pid = null
  }

  function stopProxy() {
    if (proxy) {
      try { proxy.close() } catch {}
      try { proxy.closeAllConnections?.() } catch {}
      proxy = null
    }
  }

  async function start() {
    state.desired = true
    stopping = false
    if (!state.enabled) {
      state.status = 'disabled'
      return snapshot()
    }
    if (child) return snapshot()
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    try {
      const localPort = proxy ? proxy.address().port : await startProxy()
      const bin = cloudflaredBin()
      child = spawnImpl(bin, ['tunnel', '--url', 'http://127.0.0.1:' + localPort], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      state.pid = child.pid || null
      state.status = 'starting'
      state.key = access.key
      state.probe = access.probe
      let logBuf = ''
      const onChunk = chunk => {
        const line = String(chunk)
        logBuf = (logBuf + line).slice(-8000)
        const host = parseTunnelUrl(logBuf)
        if (host && host !== state.host) {
          state.host = host
          access.host = host
          state.url = shareLink(host, access.key)
          persist()
          log?.info('tunnel address assigned', {host})
        }
        const error = describeError(line)
        if (error) {
          state.lastError = error
          log?.warn('tunnel: ' + error)
        }
      }
      child.stdout?.on('data', onChunk)
      child.stderr?.on('data', onChunk)
      child.on('error', err => {
        state.lastError = 'Cannot run cloudflared: ' + (err.code || err.message)
        log?.error(state.lastError)
      })
      child.on('exit', (code, signal) => {
        child = null
        state.pid = null
        state.verified = false
        if (stopping || !state.desired) {
          state.status = 'stopped'
          return
        }
        scheduleRetry('cloudflared exited (' + (code ?? signal) + ')')
      })
      verifyLoop()
    } catch (err) {
      scheduleRetry(err.message)
    }
    return snapshot()
  }

  async function verifyLoop() {
    const started = Date.now()
    while (child && state.desired && !stopping && !state.verified) {
      if (state.host) {
        const result = await checkRoute({host: state.host, probe: access.probe})
        if (!result) {
          state.verified = true
          state.status = 'online'
          state.attempt = 0
          persist()
          log?.info('tunnel verified', {url: state.url})
          return
        }
        state.lastError = result
      }
      if (Date.now() - started > 45_000 && state.host) {
        // Keep a registered address even if this PC cannot fetch it.
        state.status = 'online'
        persist()
        log?.warn('tunnel address kept without local HTTPS verify', {host: state.host})
        return
      }
      await new Promise(r => setTimeout(r, 2000))
    }
  }

  function stop() {
    state.desired = false
    stopping = true
    if (timer) clearTimeout(timer)
    timer = null
    stopChild()
    stopProxy()
    state.status = state.enabled ? 'stopped' : 'disabled'
    state.url = ''
    state.host = ''
    state.verified = false
    persist()
    return snapshot()
  }

  function restart() {
    stop()
    stopping = false
    state.attempt = 0
    return start()
  }

  return {start, stop, restart, snapshot, parseTunnelUrl}
}
