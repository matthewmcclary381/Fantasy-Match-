/** Detect stale sports data from the last successful NBA sync timestamp. */
export function staleData({lastSyncAt, now = Date.now(), thresholdMs = 180_000} = {}) {
  if (lastSyncAt == null || lastSyncAt === '') {
    return {stale: true, ageMs: null, lastSyncAt: null, reason: 'No successful NBA sync recorded'}
  }
  const stamp = typeof lastSyncAt === 'number' ? lastSyncAt : Date.parse(lastSyncAt)
  if (!Number.isFinite(stamp)) {
    return {stale: true, ageMs: null, lastSyncAt, reason: 'Last NBA sync timestamp is invalid'}
  }
  const ageMs = Math.max(0, now - stamp)
  if (ageMs > thresholdMs) {
    return {
      stale: true,
      ageMs,
      lastSyncAt: stamp,
      reason: 'Last successful NBA sync is older than ' + Math.round(thresholdMs / 1000) + 's'
    }
  }
  return {stale: false, ageMs, lastSyncAt: stamp, reason: ''}
}

export function readLastSync(db) {
  try {
    const row = db.prepare('SELECT max(last_synced_at) AS t FROM nba_games').get()
    return row?.t || null
  } catch {
    return null
  }
}
