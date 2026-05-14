@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title ThinkPad X1 Health Diagnostics

set "APP_ROOT=%~dp0"
set "APP_URL_BASE=http://127.0.0.1"
set "LOCAL_NODE=%~dp0runtime\nodejs\node.exe"
set "NODE_CMD="
set "DESKTOP_DIR=%USERPROFILE%\Desktop"
for /f "usebackq delims=" %%i in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "[Environment]::GetFolderPath('Desktop')"`) do set "DESKTOP_DIR=%%i"
set "TP_REPORT_DIR=%DESKTOP_DIR%\ThinkPad健康诊断报告"

if exist "%LOCAL_NODE%" (
  set "NODE_CMD=%LOCAL_NODE%"
) else (
  where node >nul 2>nul
  if not errorlevel 1 (
    for /f "delims=" %%i in ('where node') do (
      set "NODE_CMD=%%i"
      goto :node_ready
    )
  )
)

:node_ready
if "%NODE_CMD%"=="" (
  echo.
  echo [ERROR] No Node runtime found.
  echo Use the portable package that includes runtime\nodejs.
  echo.
  pause
  exit /b 1
)

echo.
echo Checking existing service...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='SilentlyContinue'; " ^
  "$targetRoot=[System.IO.Path]::GetFullPath('%APP_ROOT%').TrimEnd('\').ToLowerInvariant(); " ^
  "$portFile = Join-Path $targetRoot '.runtime-port.json'; " ^
  "function Try-OpenApp { param([int]$Port) " ^
  "  if(-not $Port -or $Port -le 0) { return $false } " ^
  "  try { " ^
  "    $uri='%APP_URL_BASE%:' + $Port + '/api/meta'; " ^
  "    $r=Invoke-WebRequest -Uri $uri -UseBasicParsing -TimeoutSec 2; " ^
  "    if($r.StatusCode -lt 200 -or $r.StatusCode -ge 300) { return $false } " ^
  "    $meta = $r.Content | ConvertFrom-Json; " ^
  "    $runningRoot=''; " ^
  "    if($meta.appRoot) { $runningRoot=[System.IO.Path]::GetFullPath([string]$meta.appRoot).TrimEnd('\').ToLowerInvariant() } " ^
  "    if($runningRoot -ne $targetRoot) { return $false } " ^
  "    try { Start-Process ('%APP_URL_BASE%:' + $Port + '/'); } catch {} " ^
  "    return $true " ^
  "  } catch { return $false } " ^
  "} " ^
  "try { " ^
  "  if(Test-Path $portFile) { " ^
  "    try { " ^
  "      $saved = Get-Content $portFile -Raw | ConvertFrom-Json; " ^
  "      if(Try-OpenApp -Port ([int]$saved.port)) { exit 0 } " ^
  "    } catch {} " ^
  "  } " ^
  "  if(Try-OpenApp -Port 17888) { exit 0 } " ^
  "  exit 1 " ^
  "} catch { " ^
  "  exit 1 " ^
  "}"

if not errorlevel 1 (
  echo Service already running. Opening browser...
  exit /b 0
)

if not exist "%~dp0server.js" (
  echo.
  echo [ERROR] Missing server.js in current folder.
  echo.
  pause
  exit /b 1
)

echo.
echo Runtime: "%NODE_CMD%"
echo Report folder: "%TP_REPORT_DIR%"
echo Starting service...
echo.
"%NODE_CMD%" "%~dp0server.js"
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo [ERROR] Service exited with code %EXIT_CODE%.
  echo The port may be occupied or files may be damaged.
  echo.
  pause
  exit /b %EXIT_CODE%
)

exit /b 0
