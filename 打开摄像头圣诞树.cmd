@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

if not exist "%ProgramFiles%\nodejs\npm.cmd" (
  echo Node.js/npm was not found in the default installation folder.
  pause
  exit /b 1
)

set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "NPM=%ProgramFiles%\nodejs\npm.cmd"

if not exist "node_modules\.bin\vite.cmd" (
  echo Installing project dependencies...
  call "%NPM%" ci
  if errorlevel 1 goto failed
)

if not exist "public\models\gesture-recognizer.task" (
  echo Downloading and verifying the local gesture model...
  call node.exe scripts\setup-model.mjs
  if errorlevel 1 goto failed
)

echo.
echo Christmas app server is starting.
echo Open http://127.0.0.1:5173/ in Edge when ready.
echo Keep this window open. Closing it stops the server.
echo.
call "%NPM%" run dev -- --host 127.0.0.1 --strictPort
if errorlevel 1 goto failed
goto end

:failed
echo.
echo Startup failed. Please keep this window open and send a screenshot of the error.
pause

:end
