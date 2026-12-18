@echo off
rem Called by Visual Studio (ModScope.sln). Usage: vs-build.cmd ModScope^|Collector Debug^|Release build^|rebuild^|clean
setlocal
set APP=%~1
set CONFIG=%~2
set ACTION=%~3
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo vs-build : error MS0001: Node.js was not found. Install Node.js 24 LTS from https://nodejs.org, then restart Visual Studio.
  exit /b 1
)

if /i "%ACTION%"=="clean" goto clean
if /i "%ACTION%"=="rebuild" call :clean || exit /b 1

if not exist "node_modules\electron\package.json" (
  echo Installing npm packages...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo vs-build : error MS0002: npm ci failed. See the messages above.
    exit /b 1
  )
)

if /i "%CONFIG%"=="Debug" (
  echo Debug is ready. Press F5 to run %APP% from source with Electron.
  exit /b 0
)

if /i "%APP%"=="Collector" (
  node collector\build.js
) else (
  node package.js
)
if errorlevel 1 (
  echo vs-build : error MS0003: Packaging %APP% failed. See the messages above.
  exit /b 1
)
echo.
echo Release output: %CD%\Release
exit /b 0

:clean
if /i "%CONFIG%"=="Debug" exit /b 0
node build\tools.js clean %APP%
exit /b %errorlevel%
