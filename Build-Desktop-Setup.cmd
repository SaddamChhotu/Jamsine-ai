@echo off
setlocal
set "COMPILER=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not exist "%COMPILER%" set "COMPILER=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not exist "%COMPILER%" (
  echo Inno Setup 6.4 or later in the 6.x series is required.
  pause
  exit /b 1
)
node "%~dp0installer\build-full-320.cjs" "%COMPILER%"
if errorlevel 1 goto failed
echo Test Setup built separately. No installation or publication was performed.
pause
exit /b 0
:failed
echo Build failed. See error above.
pause
exit /b 1
