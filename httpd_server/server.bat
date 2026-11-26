@echo off
chcp 65001 >nul
title 本地知识库 - HTTP 服务器
setlocal EnableDelayedExpansion

rem ============================================================
rem  用法:
rem    server.bat [端口] [目录] [--lan] [--readonly] [--token=xxx] [--noopen]
rem
rem    --lan       允许局域网访问（默认仅本机 127.0.0.1）
rem    --readonly  只读模式，禁用保存接口
rem    --token=xxx 写接口需要令牌（配合前端 X-KB-Token）
rem    --noopen    启动后不自动打开浏览器
rem ============================================================

set "PORT=8080"
set "DIRECTORY=..\html_note2"
set "LAN="
set "READONLY="
set "TOKEN="
set "OPEN=1"
set "ARGN=0"

:parse
if "%~1"=="" goto parsed
if /i "%~1"=="--lan"        set "LAN=1"      & shift & goto parse
if /i "%~1"=="--readonly"  set "READONLY=1" & shift & goto parse
if /i "%~1"=="--ro"        set "READONLY=1" & shift & goto parse
if /i "%~1"=="--noopen"    set "OPEN=0"     & shift & goto parse
if /i "%~1"=="--help"      goto usage
if /i "%~1"=="-h"          goto usage
if /i "%~1:~0,8"=="--token=" set "TOKEN=%~1:~8" & shift & goto parse
if /i "%~1"=="--token"     set "TOKEN=%~2" & shift & shift & goto parse
set /a ARGN+=1
if "%ARGN%"=="1" set "PORT=%~1"      & shift & goto parse
if "%ARGN%"=="2" set "DIRECTORY=%~1" & shift & goto parse
goto usage

:parsed

rem ---- 特权端口需要管理员 ----
set "NEED_ADMIN=0"
for %%p in (80 443 21 22 23 25 53 445 3389) do if "%PORT%"=="%%p" set "NEED_ADMIN=1"

net session >nul 2>&1
set "IS_ADMIN=!errorlevel!"

if "!NEED_ADMIN!"=="1" if "!IS_ADMIN!" neq "0" (
    echo.
    echo  端口 !PORT! 属于特权端口，正在申请管理员权限...
    echo.
    powershell.exe -NoProfile -Command "Start-Process cmd.exe -ArgumentList '/c','\"%~f0\"','%*' -Verb RunAs"
    exit /b
)

rem ---- 组装参数 ----
set "PSARGS=-Port %PORT% -Directory ""%DIRECTORY%"""
if defined LAN      set "PSARGS=!PSARGS! -Lan"
if defined READONLY set "PSARGS=!PSARGS! -ReadOnly"
if defined TOKEN    set "PSARGS=!PSARGS! -Token ""%TOKEN%"""

rem ---- 延迟打开浏览器 ----
if "%OPEN%"=="1" (
    start "" /b cmd /c "timeout /t 2 /nobreak >nul & start "" "http://127.0.0.1:%PORT%/"""
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-HttpServer.ps1" !PSARGS!

if errorlevel 1 (
    echo.
    echo  ============================================================
    echo   服务器启动失败
    echo  ============================================================
    echo   常见原因：
    echo     1. 端口 !PORT! 已被占用   -> 换一个：server.bat 8081
    echo     2. 目录不存在：!DIRECTORY!
    echo.
    pause
)
exit /b

:usage
echo.
echo  用法: server.bat [端口] [目录] [--lan] [--readonly] [--token=xxx] [--noopen]
echo.
echo    server.bat                       本机 8080，可读写
echo    server.bat 8081                  本机 8081
echo    server.bat 8080 ..\html_note2    指定目录
echo    server.bat --lan                 允许局域网访问
echo    server.bat --lan --readonly      局域网只读（给别人看）
echo    server.bat --lan --token=abc123  局域网可写（需令牌）
echo.
pause
exit /b
