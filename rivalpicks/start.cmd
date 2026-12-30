@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 from https://nodejs.org/ and open this file again.
  pause
  exit /b 1
)
echo Starting RivalPicks. Open the address printed below in your browser.
node --env-file-if-exists=.env server.js
if errorlevel 1 pause
