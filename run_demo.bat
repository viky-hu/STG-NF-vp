@echo off
setlocal
cd /d "%~dp0"
set STGNF_API_ORIGIN=http://127.0.0.1:8881
curl.exe -fsS --max-time 3 http://127.0.0.1:3110/api/status >nul 2>nul
if not errorlevel 1 (
  start "" "http://127.0.0.1:3110"
  exit /b 0
)
uv sync --locked
if errorlevel 1 goto :failed
uv run --no-sync stgnf prepare-demo
if errorlevel 1 goto :failed
call pnpm install --frozen-lockfile
if errorlevel 1 goto :failed
call pnpm build
if errorlevel 1 goto :failed
echo Open http://127.0.0.1:3110 when ready. Keep this window open.
start "" /b node -e "let n=0;const t=setInterval(async()=>{if(++n>60)clearInterval(t);try{const r=await fetch('http://127.0.0.1:3110/api/status');if(r.ok){clearInterval(t);require('child_process').spawn('explorer.exe',['http://127.0.0.1:3110'],{windowsHide:true})}}catch{}},1000)"
call pnpm exec concurrently -k -n API,WEB "uv run --no-sync stgnf serve --port 8881" "pnpm --filter main-platform exec next start --hostname 127.0.0.1 --port 3110"
exit /b %errorlevel%
:failed
echo Setup failed. Check the log above.
pause
exit /b 1
