@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

set "TARGET=%~dp0Start-ThinkPad-Health.bat"
set "DESKTOP=%USERPROFILE%\Desktop\ThinkPad Health Diagnostics.lnk"

if not exist "%TARGET%" (
  echo.
  echo [ERROR] Launcher file not found:
  echo %TARGET%
  echo.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$w=New-Object -ComObject WScript.Shell; " ^
  "$s=$w.CreateShortcut('%DESKTOP%'); " ^
  "$s.TargetPath='%TARGET%'; " ^
  "$s.WorkingDirectory='%~dp0'; " ^
  "$s.IconLocation='%SystemRoot%\System32\shell32.dll,220'; " ^
  "$s.Description='ThinkPad Health Diagnostics'; " ^
  "$s.Save()"

if errorlevel 1 (
  echo.
  echo [ERROR] Failed to create desktop shortcut.
  echo.
  pause
  exit /b 1
)

echo.
echo Desktop shortcut created: ThinkPad Health Diagnostics
echo.
pause
