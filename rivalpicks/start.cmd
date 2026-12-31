@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 from https://nodejs.org/ and open this file again.
  pause
  exit /b 1
)
node --env-file-if-exists=.env launch-check.mjs
if errorlevel 10 (
  pause
  exit /b 0
)
if errorlevel 1 (
  pause
  exit /b 1
)
echo Starting RivalPicks. Open the address printed below in your browser.
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" run_live.py
) else (
  echo NBA updates are offline. Run setup-nba.cmd once to enable them.
  node --env-file-if-exists=.env server.js
)
if errorlevel 1 pause
