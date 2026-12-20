@echo off
setlocal
cd /d "%~dp0"
where uv >nul 2>nul
if errorlevel 1 (
  echo uv is not installed or is not on PATH.
  echo Install uv and Python 3.12, then run uv sync.
  pause
  exit /b 1
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo pnpm is not installed or is not on PATH.
  pause
  exit /b 1
)
echo Checking the project-local Python environment.
uv sync --locked
if errorlevel 1 goto :failed
echo Checking local dashboard dependencies.
pnpm install --frozen-lockfile
if errorlevel 1 goto :failed
start "" "http://127.0.0.1:3000"
pnpm dev
exit /b %errorlevel%

:failed
echo Setup did not complete. Read the error above and rerun this launcher.
pause
exit /b 1
