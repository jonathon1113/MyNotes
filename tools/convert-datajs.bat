@echo off
rem  Pure ASCII shim: real work is done by convert-datajs.ps1
rem  Usage: drag a data.js file onto this bat, or pass the path as the first argument.
setlocal EnableDelayedExpansion

set "SRC=%~1"
if "%SRC%"=="" (
    echo.
    echo   Drag your old data.js onto this file, or type its full path below.
    echo.
    set /p "SRC=  data.js path: "
)
if "%SRC%"=="" (
    echo   No input file. Aborted.
    pause
    exit /b 1
)

set "OUT=%~dp0..\notes"

echo.
echo   Input : %SRC%
echo   Output: %OUT%
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0convert-datajs.ps1" -InputFile "%SRC%" -OutDir "%OUT%"
set "RC=%errorlevel%"

echo.
if not "%RC%"=="0" (
    echo   Failed. Check the message above.
) else (
    echo   Done. Files are in: %OUT%
)
pause
exit /b %RC%
