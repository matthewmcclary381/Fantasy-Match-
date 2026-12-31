import {existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {readLastSync, staleData} from './stale.mjs'

function openRead(path) {
  return new DatabaseSync(path, {readOnly: true})
}

export function inspectDatabase(path, {now = Date.now(), staleMs = 180_000} = {}) {
  const empty = {
    present: false,
    lastSyncAt: null,
    stale: staleData({lastSyncAt: null, now, thresholdMs: staleMs}),
    games: {active: 0, open: 0, awaiting: 0, exhibition: 0},
    players: 0,
    bots: {count: 0, lastChatAt: null, lastBetAt: null, rooms: 0},
    pendingTickets: 0
  }
  if (!path || !existsSync(path)) return empty
  let db
  try {
    db = openRead(path)
    const lastSyncAt = readLastSync(db)
    const games = {
      active: db.prepare("SELECT count(*) n FROM games WHERE status='active'").get().n,
      open: db.prepare("SELECT count(*) n FROM games WHERE status='open'").get().n,
      awaiting: db.prepare("SELECT count(*) n FROM games WHERE status='awaiting'").get().n,
      exhibition: db.prepare("SELECT count(*) n FROM games WHERE type='exhibition' AND status='active'").get().n
    }
    const players = db.prepare('SELECT count(*) n FROM users WHERE hash IS NOT NULL').get().n
    const bots = {
      count: db.prepare("SELECT count(*) n FROM users WHERE id GLOB 'bot*'").get().n,
      lastChatAt: db.prepare("SELECT max(at) t FROM chat WHERE u GLOB 'bot*'").get().t,
      lastBetAt: db.prepare("SELECT max(at) t FROM bets WHERE u GLOB 'bot*'").get().t,
      rooms: games.exhibition
    }
    const pendingTickets = db.prepare("SELECT count(*) n FROM bets WHERE status='pending'").get().n
    return {
      present: true,
      lastSyncAt,
      stale: staleData({lastSyncAt, now, thresholdMs: staleMs}),
      games,
      players,
      bots,
      pendingTickets
    }
  } catch (err) {
    return {...empty, present: true, error: err.message}
  } finally {
    try { db?.close() } catch {}
  }
}
