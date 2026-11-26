<#
.SYNOPSIS
    以管理员权限重新启动知识库服务器（由 server.bat 在需要提权时调用）

.DESCRIPTION
    单独成文件的原因：cmd.exe 对嵌套引号的处理非常脆弱，
    把提权逻辑放进 .ps1 可以完全避开 cmd 的引号转义问题，
    保证端口、目录、开关都能原样传给提权后的实例。
#>
param(
    [Parameter(Mandatory = $true)][string]$ScriptDir,
    [Parameter(Mandatory = $true)][string]$Port,
    [Parameter(Mandatory = $true)][string]$Directory,
    [string]$Switches = ''
)

$ErrorActionPreference = 'Stop'

$argList = @(
    '-NoProfile'
    '-ExecutionPolicy'
    'Bypass'
    '-File'
    (Join-Path $ScriptDir 'Start-HttpServer.ps1')
    '-Port'
    $Port
    '-Directory'
    $Directory
)

foreach ($s in ($Switches -split '\s+' | Where-Object { $_ -ne '' })) {
    if     ($s -like '--lan')      { $argList += '-Lan' }
    elseif ($s -like '--readonly') { $argList += '-ReadOnly' }
    elseif ($s -like '--readonly-all') { $argList += '-ReadOnlyAll' }
    elseif ($s -like '--token=*')  { $argList += '-Token'; $argList += $s.Substring(8) }
}

Write-Host "正在以管理员权限重新启动（端口 $Port，参数: $Switches）..." -ForegroundColor Yellow
Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Verb RunAs
