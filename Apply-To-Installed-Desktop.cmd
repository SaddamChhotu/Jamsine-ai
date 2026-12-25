@echo off
setlocal
cd /d "%~dp0"
title Jasmine AI - Stage 2: Update Installed Desktop App

echo ============================================================
echo   Jasmine AI v3.2.0 - Stage 2: Update Installed Desktop App
echo ============================================================
echo.
echo IMPORTANT:
echo   1. First make sure you tested changes in "Open Jasmine AI - Project Test.lnk".
echo   2. Quit any running Jasmine AI from the Windows System Tray before continuing.
echo.

powershell -NoProfile -Command "if (Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue) { Write-Host '[BLOCKED] Jasmine AI is still running! Please Quit it from the system tray first.' -ForegroundColor Red; exit 1 }"
if errorlevel 1 (
  pause
  exit /b 1
)

set /p CONFIRM=Type Y or YES to update Installed Desktop App (%LOCALAPPDATA%\Programs\Jasmine AI): 
if /I not "%CONFIRM%"=="Y" if /I not "%CONFIRM%"=="YES" (
  echo Cancelled. Installed Desktop App was NOT modified.
  pause
  exit /b 0
)

echo.
echo [1/3] Packing local 3.2.0 patch from current project build...
node installer\publish-update.mjs --no-bump --skip-asar --skip-apk
if errorlevel 1 goto :fail

echo.
echo [2/3] Applying patch to Installed Desktop App...
node installer\apply-local-patch.mjs
if errorlevel 1 goto :fail

echo.
echo [3/3] All patch files verified. Rechecking Project and Installed archive SHA-256...
powershell -NoProfile -Command "$h1=(Get-FileHash 'resources\app.asar').Hash; $h2=(Get-FileHash \"$env:LOCALAPPDATA\Programs\Jasmine AI\resources\app.asar\").Hash; Write-Host \"Project   app.asar: $h1\"; Write-Host \"Installed app.asar: $h2\"; if ($h1 -eq $h2) { Write-Host 'MATCH=True - Installed Desktop App updated cleanly!' -ForegroundColor Green } else { Write-Host 'MATCH=False - Hash mismatch!' -ForegroundColor Red; exit 1 }"
if errorlevel 1 goto :fail

echo.
pause
exit /b 0

:fail
echo.
echo [ERROR] Update failed. Check messages above.
pause
exit /b 1
