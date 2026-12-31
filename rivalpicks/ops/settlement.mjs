import {existsSync} from 'node:fs'
import {open} from '../store.js'

/**
 * Invoke the existing Node settlement path. Never writes scores.
 * Duplicate settlement is already a no-op: only pending tickets are paid,
 * and wallet rows are unique per user/game/reason.
 */
export function settleExisting(database, clock = Date.now) {
  if (!database || (database !== ':memory:' && !existsSync(database))) {
    return {ok: false, skipped: true, reason: 'Database file is not present yet'}
  }
  const store = open(database)
  try {
    const before = store.one("SELECT count(*) n FROM bets WHERE status='pending'")?.n || 0
    store.tx(() => store.advance(clock()))
    const after = store.one("SELECT count(*) n FROM bets WHERE status='pending'")?.n || 0
    const settled = store.one("SELECT count(*) n FROM audit WHERE action='settled'")?.n || 0
    return {ok: true, pendingBefore: before, pendingAfter: after, settledTotal: settled, at: clock()}
  } finally {
    store.db.close()
  }
}

export function settlementSnapshot(database) {
  if (!database || (database !== ':memory:' && !existsSync(database))) {
    return {pending: 0, settled: 0, awaiting: 0}
  }
  const store = open(database)
  try {
    return {
      pending: store.one("SELECT count(*) n FROM bets WHERE status='pending'")?.n || 0,
      settled: store.one("SELECT count(*) n FROM audit WHERE action='settled'")?.n || 0,
      awaiting: store.one("SELECT count(*) n FROM games WHERE status='awaiting'")?.n || 0
    }
  } finally {
    store.db.close()
  }
}
