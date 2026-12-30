@echo off
setlocal
cd /d "%~dp0"
echo Share your running RivalPicks demo over the internet via Cloudflare.
echo Anyone with the full link can use the demo. Only send it to trusted friends.
echo Use test passwords. Keep start.cmd open. Close this window to stop sharing.
choice /M "Start sharing"
if errorlevel 2 exit /b
set "PATH=%PATH%;%ProgramFiles%\cloudflared;%ProgramFiles(x86)%\cloudflared;%LOCALAPPDATA%\Microsoft\WinGet\Links"
where cloudflared.exe >nul 2>&1
if errorlevel 1 (
  echo Installing Cloudflare Tunnel with Windows Package Manager...
  winget install --id Cloudflare.cloudflared --exact --source winget
)
where cloudflared.exe >nul 2>&1
if errorlevel 1 (
  echo Install cloudflared from https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/ and reopen this launcher.
  pause
  exit /b 1
)
node --use-system-ca share.mjs
pause
