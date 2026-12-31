@echo off
setlocal
cd /d "%~dp0"
echo This removes the RivalPicks shortcut from YOUR Startup folder only.
choice /M "Disable RivalPicks auto-start for this Windows user"
if errorlevel 2 exit /b
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\RivalPicks.lnk';" ^
  "if (Test-Path -LiteralPath $startup) { Remove-Item -LiteralPath $startup -Force; Write-Host 'Removed RivalPicks auto-start.' } else { Write-Host 'Auto-start was not enabled.' }"
pause
