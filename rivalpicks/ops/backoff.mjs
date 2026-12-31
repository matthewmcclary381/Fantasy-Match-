/** Exponential restart delay. `attempt` is 0 for the first retry. */
export function backoffMs(attempt, {baseMs = 1000, maxMs = 60_000, factor = 2} = {}) {
  const n = Math.max(0, Number(attempt) || 0)
  const raw = baseMs * factor ** n
  return Math.min(maxMs, Math.round(raw))
}

export function nextRestartAt(now, attempt, options) {
  return now + backoffMs(attempt, options)
}

/** Reset the failure streak after the process stays up long enough. */
export function nextAttempt(previousAttempt, uptimeMs, stableMs = 60_000) {
  if (uptimeMs >= stableMs) return 0
  return Math.max(0, previousAttempt) + 1
}
