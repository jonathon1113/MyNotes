<#
.SYNOPSIS
    把本地知识库打包成单文件 MyNotes-V<版本>.exe

.DESCRIPTION
    1. 把 html_note2 的前端文件（不含 data.js / notes）压成 assets.zip
    2. 用 Windows 自带的 csc.exe 编译 src\KB.cs，并把 assets.zip 作为资源嵌入
    3. 输出到 dist\MyNotes-V<版本>.exe

    不使用 dotnet SDK，也不需要联网。
#>
param(
    [string]$OutDir = "",
    [string]$Version = ""
)

$ErrorActionPreference = 'Stop'

$ToolsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root     = Split-Path -Parent $ToolsDir
$Source   = Join-Path $Root 'src\KB.cs'
$WebDir   = Join-Path $Root 'html_note2'
if ([string]::IsNullOrWhiteSpace($OutDir)) { $OutDir = Join-Path $Root 'dist' }

# 版本号：优先用 -Version 参数，否则从 src\AssemblyInfo.cs 里读
if ([string]::IsNullOrWhiteSpace($Version)) {
    $asmInfoPath = Join-Path $Root 'src\AssemblyInfo.cs'
    if (Test-Path $asmInfoPath) {
        $asmText = [System.IO.File]::ReadAllText($asmInfoPath)
        $m = [regex]::Match($asmText, 'AssemblyVersion\("(\d+\.\d+\.\d+)')
        if ($m.Success) { $Version = $m.Groups[1].Value }
    }
}
if ([string]::IsNullOrWhiteSpace($Version)) { $Version = '1.0.0' }

if (-not (Test-Path $Source)) { throw "找不到源文件: $Source" }
if (-not (Test-Path $WebDir)) { throw "找不到前端目录: $WebDir" }

$csc = @(
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe',
    'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) { throw '找不到 csc.exe（需要 .NET Framework 4.x）' }

$buildId  = [guid]::NewGuid().ToString('N').Substring(0, 8)
$StageDir = Join-Path $env:TEMP ('kb_build_src_' + $buildId)
$ZipPath  = Join-Path $env:TEMP ('kb_build_' + $buildId + '.zip')

Write-Host ''
Write-Host '  [1/3] 收集前端资源' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

$webItems = @('index.html', 'app.js', 'loader.js', 'style.css')
foreach ($item in $webItems) {
    $src = Join-Path $WebDir $item
    if (-not (Test-Path $src)) { throw "缺少前端文件: $item" }
    Copy-Item $src -Destination $StageDir -Force
    Write-Host ("        + " + $item)
}

# exe 模式下永远有服务，不需要 file:// 回落用的 data.js。
# 去掉这行引用，避免浏览器请求一个必然 404 的资源（首屏会白等 100ms+）。
$stagedHtml = Join-Path $StageDir 'index.html'
$htmlText = [System.IO.File]::ReadAllText($stagedHtml, [System.Text.Encoding]::UTF8)
$htmlNew = [regex]::Replace($htmlText, '(?m)^[ \t]*<script src="data\.js"></script>[ \t]*\r?\n', '')
if ($htmlNew -ne $htmlText) {
    [System.IO.File]::WriteAllText($stagedHtml, $htmlNew, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host '        - 已移除 data.js 引用（exe 模式不需要）'
}

$assetsSrc = Join-Path $WebDir 'assets'
if (-not (Test-Path $assetsSrc)) { throw '缺少 assets 目录' }
$assetsDst = Join-Path $StageDir 'assets'
Copy-Item $assetsSrc -Destination $assetsDst -Recurse -Force
$assetCount = @(Get-ChildItem $assetsDst -Recurse -File).Count
Write-Host ("        + assets/  (" + $assetCount + " 个文件)")

$samplesSrc = Join-Path $Root 'samples'
if (-not (Test-Path $samplesSrc)) { throw '缺少 samples 目录（示例笔记）' }
$samplesDst = Join-Path $StageDir 'samples'
Copy-Item $samplesSrc -Destination $samplesDst -Recurse -Force
$sampleCount = @(Get-ChildItem $samplesDst -Recurse -File).Count
Write-Host ("        + samples/ (" + $sampleCount + " 篇示例)")

Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory($StageDir, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
$zipKb = [math]::Round((Get-Item $ZipPath).Length / 1KB)
Write-Host ("        => assets.zip  " + $zipKb + " KB")

Write-Host '  [2/3] 编译 MyNotes.exe' -ForegroundColor Cyan
$iconPath = Join-Path $Root 'assets\app.ico'
if (-not (Test-Path -LiteralPath $iconPath)) {
    Write-Host '        未找到图标，正在生成…' -ForegroundColor Yellow
    & (Join-Path $ToolsDir 'make-icon.ps1') | Out-Null
}
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Force -Path $OutDir | Out-Null }
$exeName = 'MyNotes-V' + $Version + '.exe'
$exePath = Join-Path $OutDir $exeName
if (Test-Path $exePath) { Remove-Item $exePath -Force }
Write-Host ("        版本号: " + $Version + "  ->  " + $exeName)

$fwDir = Split-Path -Parent $csc
$refs = @(
    (Join-Path $fwDir 'System.dll'),
    (Join-Path $fwDir 'System.Core.dll'),
    (Join-Path $fwDir 'System.IO.Compression.dll'),
    (Join-Path $fwDir 'System.IO.Compression.FileSystem.dll')
)

$cscArgs = @(
    '/nologo',
    '/target:winexe',
    '/platform:anycpu',
    '/optimize+',
    '/langversion:5',
    '/nowarn:1591',
    ('/out:"' + $exePath + '"'),
    ('/win32icon:"' + $iconPath + '"'),
    ('/resource:"' + $ZipPath + '",KB.assets')
)
foreach ($r in $refs) {
    if (Test-Path $r) { $cscArgs += ('/reference:"' + $r + '"') }
}
$cscArgs += ('"' + $Source + '"')
$assemblyInfo = Join-Path $Root 'src\AssemblyInfo.cs'
if (Test-Path $assemblyInfo) { $cscArgs += ('"' + $assemblyInfo + '"') }

Write-Host ("        " + $csc)
$output = & $csc $cscArgs 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    $output | ForEach-Object { Write-Host ("        " + $_) -ForegroundColor Red }
    throw ('csc 编译失败（退出码 ' + $LASTEXITCODE + '）')
}
$output | ForEach-Object { if ($_ -match 'warning') { Write-Host ("        " + $_) -ForegroundColor Yellow } }

Write-Host '  [3/3] 完成' -ForegroundColor Cyan
$exeKb = [math]::Round((Get-Item $exePath).Length / 1KB)
Write-Host ("        " + $exePath + "  (" + $exeKb + " KB)") -ForegroundColor Green
Write-Host ''

try { Remove-Item $StageDir -Recurse -Force } catch { }
