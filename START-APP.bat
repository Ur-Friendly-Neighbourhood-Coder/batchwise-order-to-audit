@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on this computer.
  echo Please open the VS Code terminal in this folder and try: node --version
  echo If that also fails, install Node.js 24 or newer, then try this launcher again.
  pause
  exit /b 1
)
powershell -NoProfile -Command "try {$c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',4173); $c.Close(); exit 0} catch {exit 1}" >nul 2>nul
if not errorlevel 1 (
  echo Batchwise is already running at http://localhost:4173
  echo If you just updated the files, press Ctrl+c in the existing server window first.
  start "" "http://localhost:4173"
  exit /b 0
)
start "Batchwise app server" /D "%~dp0" cmd /k node server.js
timeout /t 3 /nobreak >nul
start "" "http://localhost:4173"
