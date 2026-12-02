@echo off
:: =========================================================================
:: Ma-Light-App - Windows Autostart Manager (Pure ASCII Version)
:: 
:: This script manages Windows autostart configuration for the application.
:: All menu interface is written in pure ASCII to guarantee 100% compatibility
:: with any Windows CMD encoding (UTF-8, GBK, etc.) and prevent parser crash.
:: =========================================================================

pushd "%~dp0.." >nul 2>&1
set PROJECT_PATH=%CD%
popd >nul

set CMD_DIR=%PROJECT_PATH%\cmd
set STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
set LNK_NAME=Ma-Light-App.lnk
set VBS_NAME=ma-silent-start.vbs
set BAT_NAME=Ma's妙妙屋-启动.bat

set PS_PATH=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe
if not exist "%PS_PATH%" set PS_PATH=powershell

:menu
cls
echo.
echo   ==================================================
echo      Ma-Light-App - Windows Autostart Control Tool
echo   ==================================================
echo.
echo      [1] Enable Autostart (Silent Mode - No CMD Window)
echo      [2] Enable Autostart (Visible Mode - With CMD Window)
echo      [3] Disable Autostart (Clean all config)
echo      [4] Check Current Status
echo      [5] Exit
echo.
echo   ==================================================
echo.
set /p choice="  Enter choice (1-5): "

if "%choice%"=="1" goto enable_silent
if "%choice%"=="2" goto enable_visible
if "%choice%"=="3" goto disable
if "%choice%"=="4" goto status
if "%choice%"=="5" exit
goto menu

:enable_silent
echo.
echo   [INFO] Configuring Autostart in Silent Mode...
echo.

if exist "%STARTUP_DIR%\%LNK_NAME%" del /f /q "%STARTUP_DIR%\%LNK_NAME%"
if exist "%CMD_DIR%\%VBS_NAME%" del /f /q "%CMD_DIR%\%VBS_NAME%"

setlocal enabledelayedexpansion
echo Set ws = CreateObject("Wscript.Shell") > "%CMD_DIR%\%VBS_NAME%"
echo ws.run "cmd.exe /c ""!CMD_DIR!\!BAT_NAME!""", 0 >> "%CMD_DIR%\%VBS_NAME%"
endlocal

"%PS_PATH%" -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $Shortcut = $WshShell.CreateShortcut($env:APPDATA + '\Microsoft\Windows\Start Menu\Programs\Startup\' + $env:LNK_NAME); $Shortcut.TargetPath = $env:CMD_DIR + '\' + $env:VBS_NAME; $Shortcut.WorkingDirectory = $env:CMD_DIR; $Shortcut.Description = 'Ma-Light-App Autostart (Silent Mode)'; $Shortcut.Save()"

if %errorlevel% equ 0 (
    echo.
    echo   [OK]   Silent Autostart enabled successfully!
    echo   [INFO] The server will run silently in the background on startup.
    echo   [INFO] You can access it directly at: http://127.0.0.1:8787/
) else (
    echo.
    echo   [FAIL] Failed to create shortcut.
    echo          Please try running this script as Administrator.
)
echo.
pause
goto menu

:enable_visible
echo.
echo   [INFO] Configuring Autostart in Visible Mode...
echo.

if exist "%STARTUP_DIR%\%LNK_NAME%" del /f /q "%STARTUP_DIR%\%LNK_NAME%"
if exist "%CMD_DIR%\%VBS_NAME%" del /f /q "%CMD_DIR%\%VBS_NAME%"

"%PS_PATH%" -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $Shortcut = $WshShell.CreateShortcut($env:APPDATA + '\Microsoft\Windows\Start Menu\Programs\Startup\' + $env:LNK_NAME); $Shortcut.TargetPath = $env:CMD_DIR + '\' + $env:BAT_NAME; $Shortcut.WorkingDirectory = $env:CMD_DIR; $Shortcut.Description = 'Ma-Light-App Autostart (Visible Mode)'; $Shortcut.Save()"

if %errorlevel% equ 0 (
    echo.
    echo   [OK]   Visible Autostart enabled successfully!
    echo   [INFO] A command prompt window will pop up on startup.
) else (
    echo.
    echo   [FAIL] Failed to create shortcut.
    echo          Please try running this script as Administrator.
)
echo.
pause
goto menu

:disable
echo.
echo   [INFO] Disabling Autostart...
echo.

set deleted_any=0

if exist "%STARTUP_DIR%\%LNK_NAME%" (
    del /f /q "%STARTUP_DIR%\%LNK_NAME%"
    echo   [OK] Autostart shortcut removed from Windows Startup folder.
    set deleted_any=1
)

if exist "%CMD_DIR%\%VBS_NAME%" (
    del /f /q "%CMD_DIR%\%VBS_NAME%"
    echo   [OK] Helper VBS script removed.
    set deleted_any=1
)

if "%deleted_any%"=="0" (
    echo   [INFO] Autostart was not configured. No changes made.
) else (
    echo   [OK]   Autostart configuration cleaned up.
)
echo.
pause
goto menu

:status
echo.
echo   [INFO] Checking Status...
echo   --------------------------------------------------
set active_flag=0
if exist "%STARTUP_DIR%\%LNK_NAME%" (
    set active_flag=1
    echo   [STATUS] ENABLED
    if exist "%CMD_DIR%\%VBS_NAME%" (
        echo   [MODE]   Silent Mode (Background)
        echo   [FILE]   %CMD_DIR%\%VBS_NAME%
    ) else (
        echo   [MODE]   Visible Mode (Foreground)
        echo   [FILE]   %CMD_DIR%\%BAT_NAME%
    )
    echo   [LNK]    %STARTUP_DIR%\%LNK_NAME%
)

if "%active_flag%"=="0" (
    echo   [STATUS] DISABLED
)
echo   --------------------------------------------------
echo.
pause
goto menu
