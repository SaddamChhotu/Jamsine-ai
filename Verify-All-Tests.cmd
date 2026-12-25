@echo off
setlocal
cd /d "%~dp0"
title Jasmine AI - Full Health ^& Automated Test Check

echo ============================================================
echo   Jasmine AI v3.20.0 - Full Health ^& Test Verification
echo ============================================================
echo.

echo [1/6] Checking Project Launcher ^& Version...
node installer\start-project.cjs --check
if errorlevel 1 goto :fail
echo.

echo [2/6] Running Node, Sidebar/Projects, Mobile PWA ^& Installer Tests...
node --test tests\*.test.cjs remote\*.test.cjs remote\jasmine-remote\*.test.mjs installer\test-full-320.cjs installer\incremental.test.mjs
if errorlevel 1 goto :fail
echo.

echo [3/6] Running Python Voice Engine Unit Tests...
.\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p "*_test.py"
if errorlevel 1 goto :fail
echo.

echo [4/6] Running Privacy / Review Export Leak Check...
python AI_HANDOVER\export_review.py
if errorlevel 1 goto :fail
echo.

echo ============================================================
echo [5/6] Running document, mobile, packed plugin and chat UI checks...
python -B -X utf8 tests\target_rehearsal_ui.py
if errorlevel 1 goto :fail
python -B tests\documents_ui.py
if errorlevel 1 goto :fail
python -B tests\mobile_notices_ui.py
if errorlevel 1 goto :fail
python -B tests\plugin_panel_ui.py
if errorlevel 1 goto :fail
python -B -X utf8 tests\interface_ui.py --packed
if errorlevel 1 goto :fail
python -B -X utf8 tests\auxiliary_ui.py --packed
if errorlevel 1 goto :fail
python -B -X utf8 tests\reopen_ui.py --packed
if errorlevel 1 goto :fail
python -B -X utf8 tests\long_history_ui.py --packed --audit
if errorlevel 1 goto :fail

echo [6/6] Checking full Setup against the real project files...
node installer\build-full-320.cjs --check
if errorlevel 1 goto :fail
echo   ALL AUTOMATED CHECKS PASSED! Owner and device tests are separate.
echo ============================================================
if /i not "%~1"=="--quiet" pause
exit /b 0

:fail
echo.
echo ============================================================
echo   ONE OR MORE CHECKS FAILED! Review output above.
echo ============================================================
if /i not "%~1"=="--quiet" pause
exit /b 1
