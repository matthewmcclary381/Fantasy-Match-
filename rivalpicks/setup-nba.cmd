@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 goto :failed
)
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" seed_nba_schedule.py --from 2026-12-30
if errorlevel 1 goto :failed
call start.cmd
exit /b %errorlevel%
:failed
echo Setup failed. Use Python 3.11 or newer with the Windows Python launcher and check the message above.
pause
exit /b 1
