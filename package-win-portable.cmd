@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

set "npm_config_registry=https://registry.npmmirror.com"
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
set "ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/"
set "npm_config_fetch_retries=5"
set "npm_config_fetch_retry_mintimeout=20000"
set "npm_config_fetch_retry_maxtimeout=120000"
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
set "WIN_CSC_LINK="
set "WIN_CSC_KEY_PASSWORD="

echo.
echo [ThinkPad Health Desktop] regenerate app icon...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\generate-icon.ps1"
if errorlevel 1 goto :error

echo.
echo [ThinkPad Health Desktop] install dependencies...
call npm.cmd install
if errorlevel 1 (
  echo [ThinkPad Health Desktop] first install failed, retry once...
  call npm.cmd install
  if errorlevel 1 goto :error
)

echo.
echo [ThinkPad Health Desktop] build portable EXE...
if exist "dist\*.exe" del /q "dist\*.exe"
if exist "dist\*.yml" del /q "dist\*.yml"
if exist "dist\*.yaml" del /q "dist\*.yaml"
if exist "dist\*.blockmap" del /q "dist\*.blockmap"
call npm.cmd run package:win:portable
if errorlevel 1 goto :error

echo.
echo [ThinkPad Health Desktop] done. Output folder: dist
pause
exit /b 0

:error
echo.
echo [ThinkPad Health Desktop] packaging failed.
pause
exit /b 1
