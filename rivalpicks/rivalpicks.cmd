@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 from https://nodejs.org/ and open this file again.
  exit /b 1
)
if "%~1"=="" (
  node ops\cli.mjs status
  exit /b %errorlevel%
)
node ops\cli.mjs %*
exit /b %errorlevel%
