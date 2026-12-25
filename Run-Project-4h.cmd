@echo off
setlocal
cd /d "%~dp0" || exit /b 1
python -B -X utf8 tests\project_soak.py %*
exit /b %errorlevel%
