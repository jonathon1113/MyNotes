<#
.SYNOPSIS
    把旧版 data.js 转成现在的 notes/*.md 格式（一次性工具）

.DESCRIPTION
    旧版笔记写在 data.js 的 `const NOTES = [...]` 里，形如：

        {
          id: "xxx",
          title: "标题",
          category: "分类",
          tags: ["a", "b"],
          updateTime: "2026-06-08",
          content: `正文（模板字符串）`
        },

    本脚本把每个对象拆成独立的 .md 文件：YAML frontmatter + 正文。
    模板字符串里的反引号转义（\`）会自动还原。

    说明：这是开发辅助脚本，只跑一次，不会被包含进 exe。

.EXAMPLE
    .\convert-datajs.ps1 -InputFile ..\html_note2\data.js -OutDir ..\notes

.EXAMPLE
    .\convert-datajs.ps1 -InputFile data.js -OutDir notes -DryRun
#>
param(
    [Parameter(Mandatory = $true)][string]$InputFile,
    [string]$OutDir = '.\notes',
    [switch]$Force,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $InputFile)) {
    throw "找不到输入文件: $InputFile"
}
$inputPath = (Resolve-Path -LiteralPath $InputFile).Path
$text = [System.IO.File]::ReadAllText($inputPath, [System.Text.Encoding]::UTF8)

Write-Host ''
Write-Host '  旧版 data.js → Markdown 转换' -ForegroundColor Cyan
Write-Host ('  输入: ' + $inputPath)
Write-Host ('  输出: ' + $OutDir)
Write-Host ''

# ---------- 定位每个笔记对象 ----------
$anchors = [regex]::Matches($text, 'id:\s*"([^"]*)"')
if ($anchors.Count -eq 0) {
    throw '文件里没有找到 id: "..." 字段，可能不是旧版 data.js'
}

function Get-QuotedValue {
    param([string]$Block, [string]$Key)
    $m = [regex]::Match($Block, $Key + ':\s*"((?:[^"\\]|\\.)*)"')
    if ($m.Success) { return ($m.Groups[1].Value -replace '\\"', '"') }
    $m2 = [regex]::Match($Block, $Key + ":\s*'([^']*)'")
    if ($m2.Success) { return $m2.Groups[1].Value }
    return ''
}

function ConvertFrom-TemplateLiteral {
    param([string]$Raw)
    # 只还原 JS 模板字符串里用到的几种转义，普通反斜杠（如 C:\Users）保持原样
    return [regex]::Replace($Raw, '\\([`\\$])', '$1')
}

$notes = @()
for ($i = 0; $i -lt $anchors.Count; $i++) {
    $anchor = $anchors[$i]

    # 对象起点：id 之前最近的 "\n  {"
    $objStart = $text.LastIndexOf("`n  {", $anchor.Index)
    if ($objStart -lt 0) { $objStart = $text.LastIndexOf('{', $anchor.Index) }
    if ($objStart -lt 0) { continue }

    # 对象终点：下一个对象起点之前最近的 "\n  }"（没有下一个就用文件末尾）
    $limit = if ($i -lt $anchors.Count - 1) { $anchors[$i + 1].Index } else { $text.Length }
    $objEnd = $text.LastIndexOf("`n  }", $limit)
    if ($objEnd -le $objStart) { $objEnd = $text.LastIndexOf('}', $limit - 1) }
    if ($objEnd -le $objStart) { continue }

    $block = $text.Substring($objStart, $objEnd - $objStart + 1)

    $id = $anchor.Groups[1].Value
    if ([string]::IsNullOrWhiteSpace($id)) { $id = 'note-' + ($i + 1) }

    $title = Get-QuotedValue $block 'title'
    if ([string]::IsNullOrWhiteSpace($title)) { $title = $id }
    $category = Get-QuotedValue $block 'category'
    if ([string]::IsNullOrWhiteSpace($category)) { $category = '未分类' }
    $updateTime = Get-QuotedValue $block 'updateTime'
    if ([string]::IsNullOrWhiteSpace($updateTime)) {
        $updateTime = (Get-Date).ToString('yyyy-MM-dd')
    }

    $tags = @()
    $tm = [regex]::Match($block, 'tags:\s*\[(.*?)\]')
    if ($tm.Success) {
        $tags = @(
            $tm.Groups[1].Value -split ',' |
                ForEach-Object { $_.Trim().Trim('"').Trim("'") } |
                Where-Object { $_ -ne '' }
        )
    }

    # 正文：content: 之后第一个反引号 → 整个对象里最后一个反引号
    $content = ''
    $cm = [regex]::Match($block, 'content:\s*`')
    if ($cm.Success) {
        $open = $cm.Index + $cm.Length
        $close = $block.LastIndexOf('`')
        if ($close -gt $open) {
            $content = $block.Substring($open, $close - $open)
        }
    } else {
        Write-Warning ("[$id] 没找到 content 字段，正文为空")
    }
    $content = ConvertFrom-TemplateLiteral $content
    $content = $content -replace "`r`n", "`n"
    $content = $content.TrimStart("`n")
    if (-not $content.EndsWith("`n")) { $content += "`n" }

    $notes += [PSCustomObject]@{
        Id         = $id
        Title      = $title
        Category   = $category
        Tags       = $tags
        UpdateTime = $updateTime
        Content    = $content
    }
}

Write-Host ('  解析到 ' + $notes.Count + ' 篇笔记') -ForegroundColor Green
Write-Host ''

if (-not $DryRun) {
    if (-not (Test-Path -LiteralPath $OutDir)) {
        New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    }
    $OutDir = (Resolve-Path -LiteralPath $OutDir).Path
}

$written = 0
$skipped = 0
foreach ($n in $notes) {
    $fileName = ($n.Id -replace '[\\/:*?"<>|]', '_') + '.md'
    $target = Join-Path $OutDir $fileName

    $tagLine = ($n.Tags | ForEach-Object { $_ }) -join ', '
    $fm = @(
        '---'
        ('id: ' + $n.Id)
        ('title: "' + ($n.Title -replace '"', '\"') + '"')
        ('category: "' + ($n.Category -replace '"', '\"') + '"')
        ('tags: [' + $tagLine + ']')
        ('updateTime: ' + $n.UpdateTime)
        '---'
        ''
    ) -join "`n"
    $fileText = $fm + $n.Content

    if ((Test-Path -LiteralPath $target) -and -not $Force) {
        Write-Host ('    - 跳过（已存在） ' + $fileName) -ForegroundColor DarkGray
        $skipped++
        continue
    }

    if ($DryRun) {
        Write-Host ('    ? 将写入 ' + $fileName + '  (' + $fileText.Length + ' 字符)') -ForegroundColor Yellow
        continue
    }

    [System.IO.File]::WriteAllText($target, $fileText, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host ('    + ' + $fileName + '  (' + $fileText.Length + ' 字符)') -ForegroundColor Green
    $written++
}

Write-Host ''
if ($DryRun) {
    Write-Host '  这是预览模式（-DryRun），没有写入任何文件。' -ForegroundColor Yellow
} else {
    Write-Host ('  完成：写入 ' + $written + ' 篇，跳过 ' + $skipped + ' 篇') -ForegroundColor Cyan
    Write-Host ('  输出目录：' + $OutDir)
}
Write-Host ''
