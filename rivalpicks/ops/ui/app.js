const $ = q => document.querySelector(q)
let token = ''

async function loadToken() {
  const res = await fetch('/ops/token')
  token = (await res.json()).token
}

async function health() {
  const res = await fetch('/health')
  return res.json()
}

async function act(body) {
  const res = await fetch('/ops/action', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-RivalOps-Token': token},
    body: JSON.stringify(body)
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Action failed')
  return data.status || data
}

function svcCard(name, svc) {
  const state = svc?.status || 'unknown'
  const klass = state === 'online' ? 'ok' : 'bad'
  const controllable = ['server', 'worker', 'tunnel'].includes(name)
  return `<article class="card"><h3>${name}</h3><p class="${klass}">${state}</p>
    <p class="muted">${svc?.note || svc?.lastError || ''}</p>
    ${controllable ? `<div class="actions">
      <button data-svc="${name}" data-action="start">Start</button>
      <button data-svc="${name}" data-action="restart">Restart</button>
      <button data-svc="${name}" data-action="stop">Stop</button>
    </div>` : ''}</article>`
}

function render(status) {
  $('#headline').textContent = status.ok ? 'RivalPicks is online' : 'RivalPicks needs attention'
  $('#headline').className = status.ok ? 'ok' : 'bad'
  $('#services').innerHTML = Object.entries(status.services).map(([name, svc]) => svcCard(name, svc)).join('')
  const sync = status.data || {}
  $('#sync').textContent = sync.stale
    ? 'Stale: ' + (sync.staleReason || 'no recent sync')
    : 'Last sync: ' + (sync.lastSyncAt || 'unknown')
  $('#sync').className = sync.stale ? 'bad' : 'ok'
  const g = status.games || {}
  $('#games').textContent = `Active games: ${g.active || 0} · Open: ${g.open || 0} · Awaiting: ${g.awaiting || 0} · Players: ${status.players || 0}`
  const b = status.services?.bots || {}
  $('#bots').textContent = `Bots: ${b.count || 0} · Exhibition rooms: ${b.rooms || 0} · Last bot chat: ${b.lastChatAt ? new Date(b.lastChatAt).toLocaleString() : 'none yet'}`
  $('#share').value = status.shareUrl || ''
  const last = status.backup?.last
  $('#backup').textContent = last?.ok
    ? 'Last verified backup: ' + last.path
    : last?.error || 'No backup yet'
  const auto = status.autostart || {}
  $('#autostart').textContent = auto.supported
    ? (auto.enabled ? 'Enabled: ' + auto.path : 'Disabled. Uses a Startup-folder shortcut for this Windows user only.')
    : 'Auto-start install is available on the Windows PC.'
  $('#autostartBtn').textContent = auto.enabled ? 'Disable auto-start' : 'Enable auto-start'
  $('#autostartBtn').dataset.enable = auto.enabled ? '0' : '1'
  $('#errors').textContent = (status.errors && status.errors.length) ? status.errors.join('\n') : 'None'
}

async function refresh() {
  try { render(await health()) }
  catch { $('#headline').textContent = 'Control Center cannot reach the supervisor' }
}

document.addEventListener('click', async event => {
  const btn = event.target.closest('button')
  if (!btn) return
  try {
    if (btn.id === 'copy') {
      await navigator.clipboard.writeText($('#share').value)
      btn.textContent = 'Copied'
      setTimeout(() => { btn.textContent = 'Copy' }, 1200)
      return
    }
    if (btn.id === 'autostartBtn') {
      render(await act({action: 'autostart', enable: btn.dataset.enable === '1'}))
      return
    }
    if (btn.dataset.all) {
      render(await act({action: btn.dataset.all, service: 'all'}))
      return
    }
    if (btn.dataset.action === 'backup') {
      render(await act({action: 'backup'}))
      return
    }
    if (btn.dataset.svc) {
      render(await act({action: btn.dataset.action, service: btn.dataset.svc}))
    }
  } catch (err) {
    $('#headline').textContent = err.message
  }
})

await loadToken()
await refresh()
setInterval(refresh, 4000)
