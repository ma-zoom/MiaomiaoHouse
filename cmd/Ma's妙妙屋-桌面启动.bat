@echo off
chcp 65001 >nul
setlocal

rem ============================================================
rem Desktop launcher for Ma's app.
rem Copy this .bat file to Desktop if needed.
rem Change PROJECT_PATH below when the project folder moves.
rem ============================================================
set "PROJECT_PATH=E:\123MA\myProjectMA"
set "DEV_URL=http://127.0.0.1:8787/"

echo.
echo   ############################################################
echo   #                                                          #
echo   #        Ma's App - Desktop Launch Control v2.0            #
echo   #                                                          #
echo   #        Stars aligned. Coffee detected. Code awake.        #
echo   #                                                          #
echo   ############################################################
echo.
echo   [BOOT] Waking up the app house... zzz -^> go!
ping -n 2 127.0.0.1 >nul
echo   [OK]   Node.js runway lights are on.
echo   [OK]   npm cargo bay is ready.
ping -n 2 127.0.0.1 >nul
echo   [SCAN] Checking project coordinates...
echo          Path: %PROJECT_PATH%
echo          URL : %DEV_URL%
echo.

if not exist "%PROJECT_PATH%\package.json" (
    echo   [FATAL] The portal is misplaced: package.json was not found.
    echo           Edit PROJECT_PATH at the top of this bat file.
    echo           Current PROJECT_PATH: %PROJECT_PATH%
    pause
    exit /b 1
)

echo   [OK]   package.json found. This is the right door.
ping -n 2 127.0.0.1 >nul

cd /d "%PROJECT_PATH%"
if errorlevel 1 (
    echo   [FATAL] Failed to enter project path: %PROJECT_PATH%
    pause
    exit /b 1
)

echo   [OK]   Working directory locked in.

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo   [FATAL] npm.cmd was not found in PATH.
    echo           Please install Node.js or add npm to PATH.
    pause
    exit /b 1
)

echo   [OK]   npm command located.
echo.
echo   +----------------------------------------------------------+
echo   ^|  Spell prepared: npm.cmd run dev                         ^|
echo   ^|  Browser launch: Vite opens %DEV_URL%                    ^|
echo   ^|  Auto login: frontend/.env.local controls it             ^|
echo   +----------------------------------------------------------+
echo.
echo   [START] Opening the project gate...
echo   [LOAD] [##########] 100%%
echo.

call npm.cmd run dev
set "EXIT_CODE=%ERRORLEVEL%"
echo.

if not "%EXIT_CODE%"=="0" (
    echo   [ERROR] npm run dev exited with code: %EXIT_CODE%
) else (
    echo   [OK] npm run dev ended.
)

pause
exit /b %EXIT_CODE%
