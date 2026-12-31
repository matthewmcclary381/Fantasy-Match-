import {existsSync, mkdirSync, writeFileSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadConfig} from './config.mjs'
import {acquireLock, portInUse, releaseLock} from './lock.mjs'
import {createLogger} from './log.mjs'
import {createService} from './service.mjs'
import {createTunnel, readShareState} from './tunnel.mjs'
import {backupDatabase, listBackups} from './backup.mjs'
import {settleExisting} from './settlement.mjs'
import {inspectDatabase} from './inspect.mjs'
import {loadOrCreateToken} from './token.mjs'
import {createOpsServer} from './http.mjs'
import {autostartStatus, disableAutostart, enableAutostart} from './autostart.mjs'

export async function probeRivalPicks(port) {
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/', {signal: AbortSignal.timeout(1500), redirect: 'error'})
    const text = await res.text()
    return text.includes('<title>RivalPicks')
  } catch {
    return false
  }
}

export function createSupervisor(options = {}) {
  const cfg = {...loadConfig(), ...options}
  mkdirSync(cfg.dataDir, {recursive: true})
  mkdirSync(cfg.logDir, {recursive: true})
  mkdirSync(cfg.backupDir, {recursive: true})
  const log = options.log || createLogger({dir: cfg.logDir, name: 'supervisor'})
  const token = options.token || loadOrCreateToken(cfg.tokenPath)
  const services = {}
  let tunnel = null
  let http = null
  let timers = []
  let stopping = false
  let lastBackup = null
  let lastSettle = null
  let attachedServer = false
  let portConflict = ''

  const serverEnv = {
    ...cfg.childEnv,
    HOST: '127.0.0.1',
    PORT: String(cfg.appPort),
    DATABASE: cfg.database
  }

  function addTimer(fn, ms) {
    const id = setInterval(fn, ms)
    timers.push(id)
    return id
  }

  function serviceSnap(name) {
    if (name === 'tunnel') {
      const snap = tunnel?.snapshot() || {name, status: 'stopped'}
      const {key, probe, ...safe} = snap
      return safe
    }
    if (name === 'bots') {
      const server = services.server?.snapshot()
      const db = inspectDatabase(cfg.database, {staleMs: cfg.staleMs})
      const online = (server?.status === 'online' || attachedServer) && db.bots.count >= 10
      return {
        name: 'bots',
        status: online ? 'online' : server?.status === 'online' || attachedServer ? 'starting' : 'offline',
        note: 'Ten exhibition bots run inside the Node server',
        ...db.bots
      }
    }
    if (name === 'settlement') {
      return {
        name: 'settlement',
        status: lastSettle?.ok ? 'online' : lastSettle?.skipped ? 'waiting' : lastSettle ? 'error' : 'starting',
        last: lastSettle
      }
    }
    if (name === 'backup') {
      return {
        name: 'backup',
        status: lastBackup?.ok ? 'online' : lastBackup?.skipped ? 'waiting' : lastBackup ? 'error' : 'starting',
        last: lastBackup
      }
    }
    return services[name]?.snapshot() || {name, status: 'stopped'}
  }

  function getStatus() {
    const db = inspectDatabase(cfg.database, {staleMs: cfg.staleMs})
    const share = tunnel?.snapshot() || readShareState(cfg.sharePath) || {}
    const backups = listBackups(cfg.backupDir)
    const status = {
      ok: !portConflict && (services.server?.snapshot().status === 'online' || attachedServer),
      now: Date.now(),
      portConflict,
      attachedServer,
      app: 'http://127.0.0.1:' + cfg.appPort + '/',
      control: 'http://127.0.0.1:' + cfg.opsPort + '/',
      shareUrl: share.url || '',
      shareVerified: !!share.verified,
      services: {
        supervisor: {name: 'supervisor', status: stopping ? 'stopped' : 'online', pid: process.pid},
        server: attachedServer ? {name: 'server', status: 'online', attached: true} : serviceSnap('server'),
        worker: serviceSnap('worker'),
        bots: serviceSnap('bots'),
        tunnel: serviceSnap('tunnel'),
        backup: serviceSnap('backup'),
        settlement: serviceSnap('settlement')
      },
      data: {
        lastSyncAt: db.lastSyncAt,
        stale: db.stale.stale,
        staleReason: db.stale.reason,
        ageMs: db.stale.ageMs
      },
      games: db.games,
      players: db.players,
      pendingTickets: db.pendingTickets,
      backup: {
        last: lastBackup,
        files: backups.slice(0, cfg.backupKeep)
      },
      settlement: lastSettle,
      autostart: autostartStatus(),
      errors: log.recentErrors(25)
    }
    try { writeFileSync(cfg.statePath, JSON.stringify(status, null, 2)) } catch {}
    return status
  }

  async function runBackup() {
    lastBackup = await backupDatabase({source: cfg.database, dir: cfg.backupDir, keep: cfg.backupKeep})
    if (lastBackup.ok) log.info('backup verified', {path: lastBackup.path, bytes: lastBackup.bytes})
    else if (!lastBackup.skipped) log.error('backup failed', {error: lastBackup.error})
    return lastBackup
  }

  function runSettle() {
    try {
      lastSettle = settleExisting(cfg.database)
      if (lastSettle.ok) log.info('settlement tick', {pending: lastSettle.pendingAfter})
    } catch (err) {
      lastSettle = {ok: false, error: err.message, at: Date.now()}
      log.error('settlement tick failed', {error: err.message})
    }
    return lastSettle
  }

  async function startServices() {
    const busy = await portInUse(cfg.appPort, cfg.appHost)
    if (busy) {
      if (await probeRivalPicks(cfg.appPort)) {
        attachedServer = true
        log.warn('port ' + cfg.appPort + ' already serving RivalPicks; attaching without a second server')
      } else {
        portConflict = 'Port ' + cfg.appPort + ' is already in use by another process'
        log.error(portConflict)
      }
    } else {
      services.server.start()
    }
    if (!cfg.worker) log.info('NBA worker disabled by RIVAL_WORKER=0')
    else if (existsSync(cfg.python) || cfg.python === 'python3' || cfg.python === 'py') services.worker.start()
    else {
      log.warn('Python venv not found; NBA worker offline until setup-nba.cmd is run')
    }
    if (cfg.share) tunnel.start()
    for (let i = 0; i < 20 && !existsSync(cfg.database); i++) {
      await new Promise(r => setTimeout(r, 150))
    }
    runSettle()
    await runBackup()
  }

  async function onAction(body) {
    const action = String(body.action || '')
    const target = String(body.service || '')
    if (action === 'backup') return {ok: true, backup: await runBackup(), status: getStatus()}
    if (action === 'settle') return {ok: true, settlement: runSettle(), status: getStatus()}
    if (action === 'autostart') {
      const result = body.enable ? enableAutostart() : disableAutostart()
      return {ok: !!result.ok, autostart: result, status: getStatus()}
    }
    const map = {
      server: services.server,
      worker: services.worker,
      tunnel
    }
    if (target === 'all' && ['start', 'stop', 'restart'].includes(action)) {
      if (action === 'stop') {
        await services.server.stop(); await services.worker.stop(); tunnel.stop(); attachedServer = false
      } else if (action === 'start') {
        await startServices()
      } else {
        await services.server.restart(); await services.worker.restart(); await Promise.resolve(tunnel.restart())
      }
      return {ok: true, status: getStatus()}
    }
    const svc = map[target]
    if (!svc || !['start', 'stop', 'restart'].includes(action)) {
      return {ok: false, error: 'Unknown action'}
    }
    if (target === 'server' && action === 'start' && attachedServer) {
      return {ok: true, status: getStatus()}
    }
    await Promise.resolve(svc[action]())
    return {ok: true, status: getStatus()}
  }

  async function start() {
    acquireLock(cfg.lockPath, {opsPort: cfg.opsPort, appPort: cfg.appPort})
    services.server = createService({
      name: 'server',
      command: cfg.node,
      args: ['server.js'],
      cwd: cfg.root,
      env: serverEnv,
      log
    })
    services.worker = createService({
      name: 'worker',
      command: cfg.python,
      args: cfg.python === 'py' ? ['-3', '-u', 'live_nba_worker.py'] : ['-u', 'live_nba_worker.py'],
      cwd: cfg.root,
      env: {...cfg.childEnv, DATABASE: cfg.database},
      log,
      enabled: cfg.worker
    })
    tunnel = createTunnel({appPort: cfg.appPort, sharePath: cfg.sharePath, log, enabled: cfg.share})
    http = createOpsServer({
      host: cfg.opsHost,
      port: cfg.opsPort,
      token,
      uiDir: join(cfg.root, 'ops', 'ui'),
      getStatus,
      onAction,
      log
    })
    await http.listen()
    log.info('RivalOps listening', {url: 'http://127.0.0.1:' + cfg.opsPort + '/'})
    await startServices()
    addTimer(() => getStatus(), cfg.healthEveryMs)
    addTimer(() => runSettle(), cfg.settleEveryMs)
    addTimer(() => {
      if (!lastBackup?.ok) runBackup().catch(err => log.error('backup error', {error: err.message}))
    }, cfg.settleEveryMs)
    addTimer(() => { runBackup().catch(err => log.error('backup error', {error: err.message})) }, cfg.backupEveryMs)
    const shutdown = async () => {
      if (stopping) return
      stopping = true
      for (const id of timers) clearInterval(id)
      timers = []
      await services.server?.stop()
      await services.worker?.stop()
      tunnel?.stop()
      await http?.close()
      releaseLock(cfg.lockPath)
      log.info('supervisor stopped')
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    getStatus()
    return {cfg, getStatus, shutdown, token}
  }

  return {start, getStatus, onAction, runBackup, runSettle, cfg, log}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const supervisor = createSupervisor()
  supervisor.start().catch(err => {
    console.error(err.message)
    process.exit(err.code === 'ELOCKED' ? 2 : 1)
  })
}
