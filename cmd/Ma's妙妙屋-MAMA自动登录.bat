@echo off
chcp 65001 >nul
setlocal

pushd "%~dp0.." >nul 2>&1
if errorlevel 1 (
    echo [FATAL] Cannot find project root: %~dp0..
    pause
    exit /b 1
)
set "PROJECT_PATH=%CD%"
popd >nul

set "MA_AUTO_LOGIN_USERNAME=MAMA"
if exist "%~dp0auto-login.local.cmd" (
    call "%~dp0auto-login.local.cmd"
)

echo.
echo ==============================================
echo   Ma's App - MAMA Auto Login Launcher
echo ==============================================
echo.
echo [INFO] Project path: %PROJECT_PATH%
echo [INFO] Login user: %MA_AUTO_LOGIN_USERNAME%

if not defined MA_AUTO_LOGIN_PASSWORD (
    echo.
    set /p "MA_AUTO_LOGIN_PASSWORD=Enter MAMA password, or press Enter if no password is set: "
)

echo.
echo [START] Starting project and auto login...
echo.

cd /d "%PROJECT_PATH%"
if defined MA_AUTO_LOGIN_PASSWORD (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-AutoLogin.ps1" -Username "%MA_AUTO_LOGIN_USERNAME%" -Password "%MA_AUTO_LOGIN_PASSWORD%"
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-AutoLogin.ps1" -Username "%MA_AUTO_LOGIN_USERNAME%"
)

set "EXIT_CODE=%ERRORLEVEL%"
echo.
if not "%EXIT_CODE%"=="0" (
    echo [ERROR] Auto login failed. Exit code: %EXIT_CODE%
) else (
    echo [OK] Auto login script ended.
)
pause
exit /b %EXIT_CODE%
