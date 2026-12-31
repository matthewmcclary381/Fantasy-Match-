import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {ROOT} from './config.mjs'

export function startupShortcutPath() {
  if (process.platform !== 'win32') return join(ROOT, 'ops-data', 'autostart.disabled-on-this-os')
  const appdata = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'RivalPicks.lnk')
}

export function autostartStatus() {
  const path = startupShortcutPath()
  return {
    supported: process.platform === 'win32',
    enabled: process.platform === 'win32' && existsSync(path),
    path,
    method: 'Startup-folder shortcut (current user, no admin)'
  }
}

function runPowershell(script) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    windowsHide: true,
    encoding: 'utf8'
  })
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || 'PowerShell failed').trim())
  }
  return result.stdout
}

export function enableAutostart() {
  if (process.platform !== 'win32') {
    return {...autostartStatus(), ok: false, error: 'Auto-start install is Windows-only. Use install-autostart.cmd on the owner PC.'}
  }
  const shortcut = startupShortcutPath()
  const target = join(ROOT, 'rivalpicks.cmd')
  const script = [
    '$s = New-Object -ComObject WScript.Shell',
    `$l = $s.CreateShortcut(${JSON.stringify(shortcut)})`,
    `$l.TargetPath = ${JSON.stringify(target)}`,
    '$l.Arguments = "start"',
    `$l.WorkingDirectory = ${JSON.stringify(ROOT)}`,
    '$l.WindowStyle = 7',
    '$l.Description = "Start RivalPicks supervisor at login"',
    '$l.Save()'
  ].join('; ')
  runPowershell(script)
  return {...autostartStatus(), ok: true}
}

export function disableAutostart() {
  if (process.platform !== 'win32') {
    return {...autostartStatus(), ok: false, error: 'Auto-start uninstall is Windows-only. Use uninstall-autostart.cmd on the owner PC.'}
  }
  const shortcut = startupShortcutPath()
  const script = `if (Test-Path -LiteralPath ${JSON.stringify(shortcut)}) { Remove-Item -LiteralPath ${JSON.stringify(shortcut)} -Force }`
  runPowershell(script)
  return {...autostartStatus(), ok: true}
}
