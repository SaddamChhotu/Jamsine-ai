@echo off
setlocal
title Jasmine AI - Refresh project shortcut
cd /d "%~dp0" || exit /b 1
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node.exe"
echo Updating the project test copy only. No installation or publishing.
echo Compiling Voice Engine bytecode...
if exist "%~dp0resources\voice-runtime\venv\Scripts\python.exe" (
  "%~dp0resources\voice-runtime\venv\Scripts\python.exe" -m compileall -f -q "%~dp0resources\jasmine-voice"
  if errorlevel 1 goto failed
)

echo Compiling Computer and WakeWord bytecode...
if exist "%~dp0resources\computer-runtime\venv\Scripts\python.exe" (
  "%~dp0resources\computer-runtime\venv\Scripts\python.exe" -m compileall -f -q "%~dp0resources\jasmine-computer" "%~dp0resources\computer-runtime\venv\Lib\site-packages\gui_agents\s3"
  if errorlevel 1 goto failed
)
if exist "%~dp0resources\python-embedded\python.exe" (
  "%~dp0resources\python-embedded\python.exe" -m compileall -f -q "%~dp0resources\wake_word_bg.py"
  if errorlevel 1 goto failed
)

"%NODE%" "%~dp0installer\rebuild-shortcut.cjs" %*
if errorlevel 1 goto failed
if /i not "%~1"=="--quiet" pause
exit /b 0
:failed
echo Refresh failed. Read the message above before trying again.
if /i not "%~1"=="--quiet" pause
exit /b 1
