import {spawn} from 'node:child_process'
import {backoffMs, nextAttempt} from './backoff.mjs'

export function createService({
  name,
  command,
  args = [],
  cwd,
  env,
  log,
  enabled = true,
  spawnImpl = spawn,
  now = () => Date.now(),
  stableMs = 60_000
} = {}) {
  const state = {
    name,
    enabled,
    desired: false,
    status: 'stopped',
    pid: null,
    restarts: 0,
    attempt: 0,
    lastStart: null,
    lastExit: null,
    lastError: '',
    nextRestart: null
  }
  let child = null
  let timer = null
  let stopping = false

  function snapshot() {
    return {...state, pid: child?.pid || state.pid}
  }

  function clearTimer() {
    if (timer) clearTimeout(timer)
    timer = null
    state.nextRestart = null
  }

  function attach(proc) {
    child = proc
    state.pid = proc.pid || null
    state.status = 'online'
    state.lastStart = now()
    state.lastError = ''
    const started = state.lastStart
    const onData = chunk => {
      const text = String(chunk).trim()
      if (text) log?.info(name + ': ' + text.slice(0, 2000))
    }
    proc.stdout?.on('data', onData)
    proc.stderr?.on('data', chunk => {
      const text = String(chunk).trim()
      if (!text) return
      log?.warn(name + ': ' + text.slice(0, 2000))
    })
    proc.on('error', err => {
      state.lastError = err.message
      log?.error(name + ' failed to start', {error: err.message})
    })
    proc.on('exit', (code, signal) => {
      if (child !== proc) return
      const uptime = now() - started
      child = null
      state.pid = null
      state.lastExit = {at: now(), code, signal, uptime}
      if (stopping || !state.desired) {
        state.status = 'stopped'
        return
      }
      state.attempt = nextAttempt(state.attempt, uptime, stableMs)
      state.restarts += 1
      const delay = backoffMs(state.attempt - 1)
      state.status = 'restarting'
      state.nextRestart = now() + delay
      log?.warn(name + ' exited; restarting', {code, signal, delay, attempt: state.attempt})
      timer = setTimeout(() => {
        timer = null
        if (state.desired && !stopping) start()
      }, delay)
    })
  }

  function start() {
    state.desired = true
    stopping = false
    if (!state.enabled) {
      state.status = 'disabled'
      return snapshot()
    }
    if (child) return snapshot()
    clearTimer()
    if (!command) {
      state.status = 'unavailable'
      state.lastError = name + ' command is not configured'
      return snapshot()
    }
    try {
      const proc = spawnImpl(command, args, {
        cwd,
        env: {...process.env, ...env},
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: false
      })
      attach(proc)
      log?.info(name + ' started', {pid: proc.pid, command})
    } catch (err) {
      state.status = 'restarting'
      state.lastError = err.message
      const delay = backoffMs(state.attempt)
      state.attempt += 1
      state.nextRestart = now() + delay
      timer = setTimeout(() => start(), delay)
    }
    return snapshot()
  }

  function waitForExit(proc, ms = 4000) {
    if (!proc) return Promise.resolve()
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL') } catch {}
        resolve()
      }, ms)
      proc.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  async function stop() {
    state.desired = false
    stopping = true
    clearTimer()
    const proc = child
    if (proc && proc.pid) {
      try { proc.kill() } catch {}
      await waitForExit(proc)
    }
    if (child === proc) child = null
    state.pid = null
    state.status = state.enabled ? 'stopped' : 'disabled'
    return snapshot()
  }

  async function restart() {
    await stop()
    stopping = false
    state.attempt = 0
    return start()
  }

  return {name, start, stop, restart, snapshot, get child() { return child }}
}
