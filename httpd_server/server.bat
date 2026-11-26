@echo off
setlocal EnableDelayedExpansion

set PORT=%1
set DIRECTORY=%2

if "%PORT%"=="" set PORT=8080
if "%DIRECTORY%"=="" set DIRECTORY=..\html_note2

set SCRIPT_DIR=%~dp0

set NEED_ADMIN=0
if "%PORT%"=="80" set NEED_ADMIN=1
if "%PORT%"=="443" set NEED_ADMIN=1
if "%PORT%"=="21" set NEED_ADMIN=1
if "%PORT%"=="22" set NEED_ADMIN=1
if "%PORT%"=="23" set NEED_ADMIN=1
if "%PORT%"=="25" set NEED_ADMIN=1
if "%PORT%"=="53" set NEED_ADMIN=1
if "%PORT%"=="445" set NEED_ADMIN=1
if "%PORT%"=="3389" set NEED_ADMIN=1

net session >nul 2>&1
set IS_ADMIN=!errorlevel!

if "!NEED_ADMIN!"=="1" if "!IS_ADMIN!" neq "0" (
    echo ============================================================
    echo  Port !PORT! needs admin rights
    echo ============================================================
    echo.
    echo  Requesting admin rights...
    echo.
    powershell.exe -Command "Start-Process cmd.exe -ArgumentList '/c','!SCRIPT_DIR!server.bat','!PORT!','!DIRECTORY!'" -Verb RunAs
    exit /b
)

echo.
echo ============================================================
echo  HTTP Server Starting...
echo ============================================================
echo  Port:   !PORT!
echo  Directory: !DIRECTORY!
echo ============================================================
echo.
if "!IS_ADMIN!"=="0" (
    echo  [Admin Mode]
) else (
    echo  [Normal Mode]
)
echo.
echo  Press Ctrl+C to stop server
echo.

powershell.exe -ExecutionPolicy Bypass -File "!SCRIPT_DIR!Start-HttpServer.ps1" -Port !PORT! -Directory "!DIRECTORY!"

if errorlevel 1 (
    echo.
    echo ============================================================
    echo  Server startup failed!
    echo ============================================================
    echo.
    echo  Reason:
    echo    1. Port !PORT! is in use
    echo    2. Directory "!DIRECTORY!" not found
    echo.
    echo  Solution: server.bat 8081
    echo.
    pause
)