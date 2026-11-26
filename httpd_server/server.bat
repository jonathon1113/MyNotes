@echo off
rem  Pure ASCII shim. All logic lives in server.ps1 so cmd.exe never has to
rem  parse Chinese text (cmd.exe breaks UTF-8 batch files at long CJK lines).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" %*
set "RC=%errorlevel%"
rem  Keep the window open on failure so the error is readable when double-clicked.
if not "%RC%"=="0" pause
exit /b %RC%