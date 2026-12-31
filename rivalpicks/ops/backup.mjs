import {existsSync, mkdirSync, readdirSync, unlinkSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {backup, DatabaseSync} from 'node:sqlite'

export function verifyBackup(path) {
  if (!existsSync(path)) return {ok: false, error: 'Backup file missing'}
  let db
  try {
    db = new DatabaseSync(path, {readOnly: true})
    const row = db.prepare('PRAGMA integrity_check').get()
    const result = row?.integrity_check ?? Object.values(row || {})[0]
    if (result !== 'ok') return {ok: false, error: 'integrity_check: ' + result}
    return {ok: true, result: 'ok', bytes: statSync(path).size}
  } catch (err) {
    return {ok: false, error: err.message}
  } finally {
    try { db?.close() } catch {}
  }
}

export function listBackups(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(name => /^rival-\d{8}T\d{6}Z\.sqlite$/.test(name))
    .map(name => {
      const path = join(dir, name)
      return {name, path, mtime: statSync(path).mtimeMs, bytes: statSync(path).size}
    })
    .sort((a, b) => b.mtime - a.mtime)
}

export function rotateBackups(dir, keep = 7) {
  const extra = listBackups(dir).slice(keep)
  for (const item of extra) unlinkSync(item.path)
  return listBackups(dir)
}

function stamp(now = Date.now()) {
  return new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}

export async function backupDatabase({source, dir, keep = 7, now = Date.now()} = {}) {
  if (!source || !existsSync(source)) {
    return {ok: false, skipped: true, error: 'Database file is not present yet'}
  }
  mkdirSync(dir, {recursive: true})
  const dest = join(dir, 'rival-' + stamp(now) + '.sqlite')
  const src = new DatabaseSync(source)
  try {
    await backup(src, dest)
  } finally {
    src.close()
  }
  const verified = verifyBackup(dest)
  for (const extra of [dest + '-wal', dest + '-shm']) {
    try { unlinkSync(extra) } catch {}
  }
  if (!verified.ok) {
    try { unlinkSync(dest) } catch {}
    return {ok: false, error: verified.error, path: dest}
  }
  const kept = rotateBackups(dir, keep)
  return {ok: true, path: dest, bytes: verified.bytes, kept: kept.length, verified: true}
}
