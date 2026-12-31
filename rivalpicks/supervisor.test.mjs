import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, writeFileSync, existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:net'
import {EventEmitter} from 'node:events'
import {spawn} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {backoffMs, nextAttempt} from './ops/backoff.mjs'
import {acquireLock, releaseLock, readLock, portInUse} from './ops/lock.mjs'
import {staleData} from './ops/stale.mjs'
import {backupDatabase, verifyBackup, rotateBackups, listBackups} from './ops/backup.mjs'
import {createService} from './ops/service.mjs'
import {parseTunnelUrl, shareLink} from './ops/tunnel.mjs'
import {settleExisting} from './ops/settlement.mjs'
import {open} from './store.js'
import {createOpsServer} from './ops/http.mjs'
import {loadOrCreateToken} from './ops/token.mjs'
import {inspectDatabase} from './ops/inspect.mjs'
import {createSupervisor} from './ops/supervisor.mjs'
import {createLogger} from './ops/log.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'rivalops-'))

test('restart backoff grows and caps, then resets after a stable run', () => {
  assert.equal(backoffMs(0), 1000)
  assert.equal(backoffMs(1), 2000)
  assert.equal(backoffMs(2), 4000)
  assert.equal(backoffMs(10), 60_000)
  assert.equal(nextAttempt(3, 500, 60_000), 4)
  assert.equal(nextAttempt(3, 60_000, 60_000), 0)
})

test('single-instance lock rejects a live second supervisor and replaces a stale pid', t => {
  const dir = tmp()
  const path = join(dir, 'supervisor.lock')
  acquireLock(path)
  assert.equal(readLock(path).pid, process.pid)
  assert.throws(() => acquireLock(path), /already running/)
  releaseLock(path)
  writeFileSync(path, JSON.stringify({pid: 999_999_999, startedAt: Date.now()}))
  assert.equal(readLock(path).stale, true)
  acquireLock(path)
  assert.equal(readLock(path).pid, process.pid)
  const live = join(dir, 'other.lock')
  const holder = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], {stdio: 'ignore'})
  t.after(() => holder.kill())
  writeFileSync(live, JSON.stringify({pid: holder.pid, startedAt: Date.now()}))
  assert.throws(() => acquireLock(live), /already running/)
  holder.kill()
  releaseLock(path)
  assert.equal(existsSync(path), false)
})

test('detects when a TCP port is already in use', async () => {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  assert.equal(await portInUse(port), true)
  await new Promise(resolve => server.close(resolve))
  assert.equal(await portInUse(port), false)
})

test('stale sports data uses the last successful sync timestamp', () => {
  const now = Date.parse('2026-12-30T18:00:00Z')
  assert.equal(staleData({lastSyncAt: null, now}).stale, true)
  assert.equal(staleData({lastSyncAt: 'not-a-date', now}).stale, true)
  const fresh = staleData({lastSyncAt: '2026-12-30T17:59:00Z', now, thresholdMs: 180_000})
  assert.equal(fresh.stale, false)
  const old = staleData({lastSyncAt: '2026-12-30T17:50:00Z', now, thresholdMs: 180_000})
  assert.equal(old.stale, true)
  assert.match(old.reason, /older than/)
})

test('backup copies SQLite, verifies integrity, and rotates old files', async () => {
  const dir = tmp()
  const source = join(dir, 'rival.sqlite')
  const backups = join(dir, 'backups')
  const db = new DatabaseSync(source)
  db.exec("CREATE TABLE users(id TEXT); INSERT INTO users VALUES ('keep-me')")
  db.close()
  const first = await backupDatabase({source, dir: backups, keep: 2, now: Date.parse('2026-12-30T10:00:00Z')})
  assert.equal(first.ok, true)
  assert.equal(verifyBackup(first.path).ok, true)
  const copy = new DatabaseSync(first.path, {readOnly: true})
  assert.equal(copy.prepare('SELECT id FROM users').get().id, 'keep-me')
  copy.close()
  await backupDatabase({source, dir: backups, keep: 2, now: Date.parse('2026-12-30T11:00:00Z')})
  await backupDatabase({source, dir: backups, keep: 2, now: Date.parse('2026-12-30T12:00:00Z')})
  assert.equal(listBackups(backups).length, 2)
  rotateBackups(backups, 2)
  const bad = join(dir, 'broken.sqlite')
  writeFileSync(bad, 'not a database')
  assert.equal(verifyBackup(bad).ok, false)
})

test('crashed services restart with backoff and stay down after stop', async () => {
  const starts = []
  function fakeSpawn() {
    const proc = new EventEmitter()
    proc.pid = 1000 + starts.length
    proc.stdout = new EventEmitter()
    proc.stderr = new EventEmitter()
    proc.kill = () => proc.emit('exit', 0, 'SIGTERM')
    starts.push(proc)
    queueMicrotask(() => proc.emit('exit', 1, null))
    return proc
  }
  const svc = createService({
    name: 'server',
    command: 'node',
    spawnImpl: fakeSpawn,
    stableMs: 60_000
  })
  svc.start()
  assert.equal(starts.length, 1)
  await new Promise(r => setTimeout(r, 30))
  assert.equal(svc.snapshot().status, 'restarting')
  assert.ok(svc.snapshot().nextRestart > Date.now())
  svc.stop()
  const count = starts.length
  await new Promise(r => setTimeout(r, 1200))
  assert.equal(starts.length, count)
  assert.equal(svc.snapshot().status, 'stopped')
})

test('manual restart ignores the previous process exit and stays online', async () => {
  const procs = []
  function fakeSpawn() {
    const proc = new EventEmitter()
    proc.pid = 2000 + procs.length
    proc.stdout = new EventEmitter()
    proc.stderr = new EventEmitter()
    proc.kill = () => setTimeout(() => proc.emit('exit', 0, 'SIGTERM'), 20)
    procs.push(proc)
    return proc
  }
  const svc = createService({name: 'server', command: 'node', spawnImpl: fakeSpawn})
  svc.start()
  await svc.restart()
  assert.equal(procs.length, 2)
  assert.equal(svc.snapshot().status, 'online')
  assert.equal(svc.snapshot().pid, procs[1].pid)
  await svc.stop()
})

test('settlement uses existing advance logic and does not pay a ticket twice', () => {
  const dir = tmp()
  const path = join(dir, 'game.sqlite')
  const store = open(path)
  store.advance(Date.now())
  store.db.close()
  const first = settleExisting(path)
  const second = settleExisting(path)
  assert.equal(first.ok, true)
  assert.equal(second.ok, true)
  assert.equal(second.settledTotal, first.settledTotal)
  const snap = inspectDatabase(path)
  assert.equal(snap.present, true)
})

test('tunnel URL parser reads cloudflared quick-tunnel output', () => {
  const host = parseTunnelUrl('INF |  https://fuzzy-demo-123.trycloudflare.com  |')
  assert.equal(host, 'fuzzy-demo-123.trycloudflare.com')
  assert.equal(shareLink(host, 'abc'), 'https://fuzzy-demo-123.trycloudflare.com/?pass=abc')
  assert.equal(parseTunnelUrl('no url here'), '')
})

test('health endpoint is local JSON and control actions require the token', async t => {
  const dir = tmp()
  const token = loadOrCreateToken(join(dir, 'control.token'))
  let hits = 0
  const ops = createOpsServer({
    host: '127.0.0.1',
    port: 0,
    token,
    uiDir: join(dir),
    getStatus: () => ({ok: true, hits}),
    onAction: async () => { hits++; return {ok: true} }
  })
  const addr = await ops.listen()
  t.after(() => ops.close())
  const health = await fetch('http://127.0.0.1:' + addr.port + '/health')
  assert.equal(health.status, 200)
  assert.equal((await health.json()).ok, true)
  const denied = await fetch('http://127.0.0.1:' + addr.port + '/ops/action', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: '{}'
  })
  assert.equal(denied.status, 401)
  const allowed = await fetch('http://127.0.0.1:' + addr.port + '/ops/action', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-RivalOps-Token': token},
    body: JSON.stringify({action: 'backup'})
  })
  assert.equal(allowed.status, 200)
  assert.equal(hits, 1)
})

test('supervisor health reports stale data and refuses a duplicate lock', async t => {
  const dir = tmp()
  const appPort = await freePort()
  const opsPort = await freePort()
  const cfg = {
    dataDir: dir,
    logDir: join(dir, 'logs'),
    backupDir: join(dir, 'backups'),
    lockPath: join(dir, 'supervisor.lock'),
    tokenPath: join(dir, 'control.token'),
    statePath: join(dir, 'status.json'),
    sharePath: join(dir, 'share.json'),
    database: join(dir, 'rival.sqlite'),
    appPort,
    opsPort,
    share: false,
    worker: false,
    backupEveryMs: 60_000,
    settleEveryMs: 60_000,
    log: createLogger({dir: join(dir, 'logs')})
  }
  const first = createSupervisor(cfg)
  const started = await first.start()
  t.after(() => started.shutdown())
  const health = await fetch('http://127.0.0.1:' + opsPort + '/health')
  const body = await health.json()
  assert.equal(health.status, 200)
  assert.equal(body.data.stale, true)
  const second = createSupervisor(cfg)
  await assert.rejects(() => second.start(), /already running/)
})

async function freePort() {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}
