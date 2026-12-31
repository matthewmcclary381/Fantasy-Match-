import {spawn} from 'node:child_process'
import {existsSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {loadConfig} from './config.mjs'
import {pidAlive, readLock} from './lock.mjs'
import {readShareState} from './tunnel.mjs'

const cfg = loadConfig()
const cmd = (process.argv[2] || 'status').toLowerCase()

async function health() {
  try {
    const res = await fetch('http://127.0.0.1:' + cfg.opsPort + '/health', {signal: AbortSignal.timeout(1500)})
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

function startDetached() {
  mkdirSync(cfg.dataDir, {recursive: true})
  const lock = readLock(cfg.lockPath)
  if (lock && !lock.stale) {
    console.log('RivalPicks supervisor already running (pid ' + lock.pid + ')')
    return 0
  }
  const out = join(cfg.logDir, 'supervisor-stdio.log')
  mkdirSync(cfg.logDir, {recursive: true})
  const child = spawn(process.execPath, [join(cfg.root, 'ops', 'supervisor.mjs')], {
    cwd: cfg.root,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env
  })
  child.unref()
  writeFileSync(join(cfg.dataDir, 'supervisor.pid'), String(child.pid))
  console.log('RivalPicks supervisor starting in the background (pid ' + child.pid + ')')
  console.log('Control Center: http://127.0.0.1:' + cfg.opsPort + '/')
  console.log('App: http://127.0.0.1:' + cfg.appPort + '/')
  return 0
}

async function waitForHealth(tries = 50) {
  for (let i = 0; i < tries; i++) {
    const status = await health()
    if (status) return status
    await new Promise(r => setTimeout(r, 200))
  }
  return null
}

async function stopSupervisor() {
  const lock = readLock(cfg.lockPath)
  const pidFile = join(cfg.dataDir, 'supervisor.pid')
  const pid = lock?.pid || (existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0)
  if (!pid || !pidAlive(pid)) {
    console.log('RivalPicks supervisor is not running')
    return 0
  }
  try { process.kill(pid, 'SIGTERM') } catch (err) {
    console.error('Could not stop supervisor: ' + err.message)
    return 1
  }
  for (let i = 0; i < 60; i++) {
    if (!pidAlive(pid)) {
      console.log('RivalPicks stopped')
      return 0
    }
    await new Promise(r => setTimeout(r, 150))
  }
  try { process.kill(pid, 'SIGKILL') } catch {}
  console.log('RivalPicks supervisor was force-stopped')
  return 0
}

function printStatus(status) {
  if (!status) {
    const lock = readLock(cfg.lockPath)
    if (lock && !lock.stale) console.log('Supervisor pid ' + lock.pid + ' is running but health endpoint is not responding yet')
    else console.log('RivalPicks is stopped')
    return
  }
  console.log(status.ok ? 'RivalPicks is online' : 'RivalPicks needs attention')
  console.log('App: ' + status.app)
  console.log('Control Center: ' + status.control)
  for (const [name, svc] of Object.entries(status.services)) {
    console.log('  ' + name + ': ' + svc.status)
  }
  if (status.data?.stale) console.log('Sports data: STALE — ' + status.data.staleReason)
  else console.log('Sports data: last sync ' + (status.data?.lastSyncAt || 'unknown'))
  if (status.shareUrl) console.log('Share link: ' + status.shareUrl)
  else console.log('Share link: not ready')
  if (status.portConflict) console.log(status.portConflict)
}

const actions = {
  async start() {
    const code = startDetached()
    printStatus(await waitForHealth())
    return code
  },
  async stop() {
    return stopSupervisor()
  },
  async restart() {
    await stopSupervisor()
    return actions.start()
  },
  async status() {
    printStatus(await health())
    return 0
  },
  async url() {
    const status = await health()
    const share = status?.shareUrl || readShareState(cfg.sharePath)?.url || ''
    if (!share) {
      console.log('No public share link yet. Start RivalPicks and wait for the tunnel.')
      return 1
    }
    console.log(share)
    return 0
  },
  async health() {
    const status = await health()
    console.log(JSON.stringify(status || {ok: false, error: 'supervisor offline'}, null, 2))
    return status ? 0 : 1
  }
}

if (!actions[cmd]) {
  console.log('Usage: rivalpicks start|stop|restart|status|url|health')
  process.exit(1)
}
process.exit(await actions[cmd]())
