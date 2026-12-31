import {existsSync, readFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function parseEnv(text) {
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
  }
  return out
}

export function loadConfig(overrides = {}) {
  const envFile = join(ROOT, '.env')
  const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}
  const env = {...fileEnv, ...process.env, ...overrides}
  const childEnv = {...fileEnv}
  const dataDir = resolve(ROOT, env.RIVAL_OPS_DIR || 'ops-data')
  const database = resolve(ROOT, env.DATABASE || 'rival.sqlite')
  return {
    root: ROOT,
    dataDir,
    logDir: join(dataDir, 'logs'),
    backupDir: join(ROOT, 'backups'),
    lockPath: join(dataDir, 'supervisor.lock'),
    tokenPath: join(dataDir, 'control.token'),
    statePath: join(dataDir, 'status.json'),
    sharePath: join(dataDir, 'share.json'),
    database,
    appHost: '127.0.0.1',
    appPort: Number(env.PORT) || 4188,
    opsHost: '127.0.0.1',
    opsPort: Number(env.RIVAL_OPS_PORT) || 4288,
    staleMs: Number(env.RIVAL_STALE_MS) || 180_000,
    backupEveryMs: Number(env.RIVAL_BACKUP_MS) || 60 * 60 * 1000,
    backupKeep: Number(env.RIVAL_BACKUP_KEEP) || 7,
    settleEveryMs: Number(env.RIVAL_SETTLE_MS) || 15_000,
    healthEveryMs: 4000,
    share: env.RIVAL_SHARE !== '0',
    worker: env.RIVAL_WORKER !== '0',
    python: pythonPath(),
    node: process.execPath,
    childEnv
  }
}

export function pythonPath() {
  const win = join(ROOT, '.venv', 'Scripts', 'python.exe')
  const unix = join(ROOT, '.venv', 'bin', 'python')
  if (existsSync(win)) return win
  if (existsSync(unix)) return unix
  return process.platform === 'win32' ? 'py' : 'python3'
}

export function cloudflaredBin() {
  const names = process.platform === 'win32' ? ['cloudflared.exe'] : ['cloudflared']
  const extras = process.platform === 'win32'
    ? [
        join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', 'cloudflared.exe'),
        join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', 'cloudflared.exe'),
        join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe')
      ]
    : ['/usr/local/bin/cloudflared', '/tmp/cloudflared']
  for (const path of extras) if (path && existsSync(path)) return path
  return names[0]
}
