@echo off
setlocal
cd /d "%~dp0"
echo This creates a shortcut in YOUR Startup folder so RivalPicks starts when you sign in.
echo It does not require Administrator and does not change system-wide settings.
choice /M "Enable RivalPicks auto-start for this Windows user"
if errorlevel 2 exit /b
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\RivalPicks.lnk';" ^
  "$s = New-Object -ComObject WScript.Shell;" ^
  "$l = $s.CreateShortcut($startup);" ^
  "$l.TargetPath = '%~dp0rivalpicks.cmd';" ^
  "$l.Arguments = 'start';" ^
  "$l.WorkingDirectory = '%~dp0';" ^
  "$l.WindowStyle = 7;" ^
  "$l.Description = 'Start RivalPicks supervisor at login';" ^
  "$l.Save();" ^
  "Write-Host ('Created ' + $startup)"
if errorlevel 1 (
  echo Could not create the Startup shortcut.
  pause
  exit /b 1
)
echo Auto-start is enabled. Run uninstall-autostart.cmd to remove it.
pause
