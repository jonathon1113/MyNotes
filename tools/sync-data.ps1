<#
.SYNOPSIS
    把 notes/*.md 同步成 data.js（file:// 双击打开时的只读回落数据）

.DESCRIPTION
    服务模式（http://）下前端直接读 notes/*.md，data.js 用不到；
    但双击 index.html（file://）时浏览器无法读取本地目录，只能靠这份内嵌数据。
    改完 notes/ 下的笔记后跑一次本脚本，两份数据就保持一致。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\tools\sync-data.ps1
#>
param(
    [string]$NotesDir = (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\html_note2\notes'),
    [string]$OutFile  = (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\html_note2\data.js')
)

$ErrorActionPreference = 'Stop'
$NotesDir = (Resolve-Path $NotesDir).Path
$OutFile  = [System.IO.Path]::GetFullPath($OutFile)

function Escape-JsTemplate {
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    $t = $Text.Replace('\', '\\')   # 反斜杠先转义
    $t = $t.Replace('`', '\`')       # 反引号
    $t = $t.Replace('${', '\${')     # 模板变量
    return $t
}

function Get-Meta {
    param([string[]]$Lines)
    $meta = [ordered]@{}
    if ($Lines.Count -eq 0 -or $Lines[0].Trim() -ne '---') { return $meta }
    for ($i = 1; $i -lt $Lines.Count; $i++) {
        if ($Lines[$i].Trim() -eq '---') { break }
        if ($Lines[$i] -match '^\s*([A-Za-z0-9_]+)\s*:\s*(.*)$') {
            $meta[$Matches[1]] = $Matches[2].Trim()
        }
    }
    return $meta
}

$files = @(Get-ChildItem -LiteralPath $NotesDir -Filter '*.md' -File | Sort-Object Name)
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('/**')
[void]$sb.AppendLine(' * 知识库笔记数据 —— 【自动生成，请勿手工修改】')
[void]$sb.AppendLine(' *')
[void]$sb.AppendLine(' * 由 tools\sync-data.ps1 从 notes\*.md 生成。')
[void]$sb.AppendLine(' * 日常维护请直接编辑 notes\ 目录下的 .md 文件，然后重新运行本脚本。')
[void]$sb.AppendLine(' *')
[void]$sb.AppendLine(' * 说明：正常通过 httpd_server\server.bat 启动时，前端直接读取 notes\*.md，')
[void]$sb.AppendLine(' *       本文件仅用于「双击 index.html（file:// 协议）」的只读回落场景。')
[void]$sb.AppendLine(' */')
[void]$sb.AppendLine('const NOTES = [')

foreach ($f in $files) {
    $raw = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
    $lines = $raw -split "`r?`n"
    $meta = Get-Meta $Lines
    $body = $raw
    if ($lines.Count -gt 0 -and $lines[0].Trim() -eq '---') {
        for ($i = 1; $i -lt $lines.Count; $i++) {
            if ($lines[$i].Trim() -eq '---') { $body = ($lines[($i+1)..($lines.Count-1)] -join "`n"); break }
        }
    }
    $id = $f.BaseName
    if ($meta.Contains('id') -and $meta['id']) { $id = $meta['id'] }
    $title = $f.BaseName
    if ($meta.Contains('title') -and $meta['title']) { $title = $meta['title'].Trim('"').Trim("'") }
    $category = '未分类'
    if ($meta.Contains('category') -and $meta['category']) { $category = $meta['category'].Trim('"').Trim("'") }
    $tags = @()
    if ($meta.Contains('tags') -and $meta['tags']) {
        $t = $meta['tags'].Trim()
        if ($t.StartsWith('[') -and $t.EndsWith(']')) { $t = $t.Substring(1, $t.Length-2) }
        $tags = @($t -split ',' | ForEach-Object { $_.Trim().Trim('"').Trim("'") } | Where-Object { $_ -ne '' })
    }
    $updateTime = $f.LastWriteTime.ToString('yyyy-MM-dd')
    if ($meta.Contains('updateTime') -and $meta['updateTime']) { $updateTime = $meta['updateTime'].Trim('"').Trim("'") }

    $tagStr = ($tags | ForEach-Object { '"' + $_ + '"' }) -join ', '
    $escBody = Escape-JsTemplate $body

    [void]$sb.AppendLine('  {')
    [void]$sb.AppendLine('    id: "' + $id + '",')
    [void]$sb.AppendLine('    title: "' + ($title -replace '"', '\"') + '",')
    [void]$sb.AppendLine('    category: "' + ($category -replace '"', '\"') + '",')
    [void]$sb.AppendLine('    tags: [' + $tagStr + '],')
    [void]$sb.AppendLine('    updateTime: "' + $updateTime + '",')
    [void]$sb.AppendLine('    content: `' + $escBody + '`')
    [void]$sb.AppendLine('  },')
}
# 收尾：去掉最后一个对象后的逗号，再补上数组结束符
$text = $sb.ToString().TrimEnd()
if ($text.EndsWith(',')) { $text = $text.Substring(0, $text.Length - 1) }
$text = $text + "`n];`n"
[void]$sb.Clear()
[void]$sb.Append($text)

[System.IO.File]::WriteAllText($OutFile, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Write-Host ("已生成 " + $OutFile + "  （" + $files.Count + " 篇笔记）") -ForegroundColor Green