@echo off
setlocal
cd /d "%~dp0"
title Jasmine AI - 1-Click Personal Data Backup

echo ============================================================
echo   Jasmine AI - Personal Data Backup (Chats, Projects, Memory)
echo ============================================================
echo.
echo Includes profile, separate file memory and personal Markdown files if present.
echo Quit Jasmine AI from the tray first.
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0installer\backup-profile.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] Backup failed.
  pause
  exit /b 1
)

echo.
echo NOTE: Keep Previous-Updates\Manual-Backups PRIVATE (never upload or share).
pause
exit /b 0
