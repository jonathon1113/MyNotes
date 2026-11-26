<#
.SYNOPSIS
    本地知识库 · 服务器启动器

.DESCRIPTION
    参数解析、帮助、提权全部在这里完成，server.bat 只做一层纯 ASCII 的壳。
    这样做的原因：cmd.exe 解析 UTF-8 批处理时，中文多字节字符容易把长行
    从中间截断，导致后半句被当成命令执行。把逻辑放进 PowerShell 可以根治。
#>
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$CliArgs
)

$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $null = chcp 65001
    $Host.UI.RawUI.WindowTitle = '本地知识库 - HTTP 服务器'
} catch { }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# ---------------- 默认值 ----------------
$Port        = 8080
$Directory   = '..\html_note2'
$Lan         = $false
$ReadOnly    = $false
$ReadOnlyAll = $false
$Token       = ''
$Open        = $false

# ---------------- 帮助 ----------------
function Show-Help {
    $c = 'Cyan'; $g = 'DarkGray'
    Write-Host ''
    Write-Host '  本地知识库 · 服务器' -ForegroundColor $c
    Write-Host '  ────────────────────────────────────────────────────────────' -ForegroundColor $g
    Write-Host ''
    Write-Host '  用法' -ForegroundColor White
    Write-Host '    server.bat [端口] [目录] [选项…]'
    Write-Host ''
    Write-Host '  示例' -ForegroundColor White
    Write-Host '    server.bat                        本机 8080，可读写'
    Write-Host '    server.bat 8081                   换端口'
    Write-Host '    server.bat 8080 D:\notes          指定站点目录'
    Write-Host '    server.bat --open                 启动后自动打开浏览器'
    Write-Host '    server.bat --lan                  允许局域网访问'
    Write-Host '    server.bat --lan --readonly       局域网只读，本机仍可编辑'
    Write-Host '    server.bat --lan --readonly-all   所有人只读（本机也不能写）'
    Write-Host '    server.bat --lan --token=abc123   局域网可写（需令牌）'
    Write-Host ''
    Write-Host '  选项' -ForegroundColor White
    Write-Host '    --lan             监听局域网 IP（需要管理员权限，会自动提权）'
    Write-Host '    --readonly        只读；与 --lan 同用时为「局域网只读、本机可写」'
    Write-Host '    --readonly-all    完全只读，任何来源（含本机）都不能保存'
    Write-Host '    --token=xxx       写接口需要 X-KB-Token 头'
    Write-Host '    --open            启动后自动打开浏览器（默认不打开）'
    Write-Host '    -h, --help        显示本帮助'
    Write-Host ''
    Write-Host '  提示' -ForegroundColor White
    Write-Host '    本机编辑用 http://127.0.0.1:端口/，局域网分享用打印出来的局域网地址。'
    Write-Host ''
}

# ---------------- 解析参数 ----------------
for ($i = 0; $i -lt $CliArgs.Count; $i++) {
    $a = $CliArgs[$i]
    switch -Regex ($a) {
        '^(?i)-h$|^(?i)--help$' { Show-Help; exit 0 }
    }
    if ($a -ieq '--lan') { $Lan = $true; continue }
    if ($a -ieq '--readonly' -or $a -ieq '--ro') { $ReadOnly = $true; continue }
    if ($a -ieq '--readonly-all') { $ReadOnlyAll = $true; continue }
    if ($a -ieq '--open') { $Open = $true; continue }
    if ($a -ieq '--noopen') { $Open = $false; continue }
    if ($a -ilike '--token=*') { $Token = $a.Substring(8); continue }
    if ($a -ieq '--token') {
        if ($i + 1 -lt $CliArgs.Count) { $i++; $Token = $CliArgs[$i] }
        continue
    }
    if ($a -match '^\d+$' -and $Port -eq 8080) { $Port = [int]$a; continue }
    if ($a -notmatch '^-') { $Directory = $a; continue }

    Write-Host ("  未知参数: " + $a) -ForegroundColor Red
    Write-Host '  用 server.bat --help 查看用法' -ForegroundColor Yellow
    exit 1
}

# ---------------- 管理员判定 ----------------
function Test-IsAdmin {
    try {
        $id = [Security.Principal.WindowsIdentity]::GetCurrent()
        return (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole(
            [Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch { return $false }
}

$needAdmin = $Lan -or ($Port -lt 1024)
if ($needAdmin -and -not (Test-IsAdmin)) {
    Write-Host ''
    if ($Lan) { Write-Host '  局域网模式需要管理员权限，正在申请…' -ForegroundColor Yellow }
    else      { Write-Host ("  端口 " + $Port + ' 需要管理员权限，正在申请…') -ForegroundColor Yellow }
    Write-Host ''

    $target = Join-Path $ScriptDir 'Start-HttpServer.ps1'
    $argList = @('-NoProfile','-ExecutionPolicy','Bypass','-File', $target,
                 '-Port', "$Port", '-Directory', $Directory)
    if ($Lan)         { $argList += '-Lan' }
    if ($ReadOnly)    { $argList += '-ReadOnly' }
    if ($ReadOnlyAll) { $argList += '-ReadOnlyAll' }
    if ($Token)       { $argList += @('-Token', $Token) }

    Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Verb RunAs
    exit 0
}

# ---------------- 启动 ----------------
$serverScript = Join-Path $ScriptDir 'Start-HttpServer.ps1'

if ($Open) {
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',
        ("timeout /t 2 /nobreak >nul & start `"`" `"http://127.0.0.1:$Port/`"") -WindowStyle Hidden
}

& $serverScript -Port $Port -Directory $Directory -Lan:$Lan -ReadOnly:$ReadOnly -ReadOnlyAll:$ReadOnlyAll -Token $Token