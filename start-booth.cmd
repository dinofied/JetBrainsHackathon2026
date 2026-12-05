@echo off
rem Edge Case booth: double-click to start the game server and open the TV screen.
setlocal
title Edge Case booth
cd /d "%~dp0"
if not defined PORT set PORT=8080
set "URL=http://localhost:%PORT%"
rem Health check on 127.0.0.1: "localhost" may try IPv6 (::1) first, and the server listens on IPv4.
set "HEALTH=http://127.0.0.1:%PORT%/api/health"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(+process.versions.node.split('.')[0] < 20 ? 1 : 0)"
if errorlevel 1 goto oldnode

call :health
if not errorlevel 1 (
  echo The Edge Case server is already running.
  goto open
)

echo Starting the Edge Case server...
start "Edge Case server" /D "%~dp0server" cmd /k node src\index.js

set /a tries=0
:wait
call :health
if not errorlevel 1 goto open
set /a tries+=1
if %tries% geq 30 goto noanswer
timeout /t 1 /nobreak >nul
goto wait

:open
echo Opening %URL%/tv
start "" "%URL%/tv"
exit /b 0

:health
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%HEALTH%'; if ($r.StatusCode -eq 200) { exit 0 } } catch { }; exit 1" >nul 2>nul
exit /b %errorlevel%

:nonode
echo.
echo   Node.js is not installed on this computer.
echo   Install the LTS version from https://nodejs.org/
echo   then double-click start-booth.cmd again.
echo.
pause
exit /b 1

:oldnode
echo.
echo   This Node.js is too old. Edge Case needs Node.js 20 or newer.
echo   Install the LTS version from https://nodejs.org/
echo   then double-click start-booth.cmd again.
echo.
pause
exit /b 1

:noanswer
echo.
echo   The server did not answer within 30 seconds.
echo   Look at the "Edge Case server" window for the error.
echo.
pause
exit /b 1
