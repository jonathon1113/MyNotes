<#
.SYNOPSIS
    本地知识库 HTTP 服务器（PowerShell 5.1+ / Windows 内置，无需任何额外依赖）

.DESCRIPTION
    为 html_note2 提供的本地服务，三件事：
      1. 静态文件服务（index.html / assets / notes/*.md）
      2. GET  /api/notes   扫描 notes/ 目录，返回笔记索引 JSON（含 frontmatter 元数据）
      3. POST /api/save   把编辑后的内容原子写回 notes/*.md

    访问控制：
      -Lan        额外监听本机所有 IPv4 地址，允许局域网访问（默认仅 127.0.0.1）
      -ReadOnly   只读模式
                  单独使用时：所有人都不能保存
                  与 -Lan 同用时：局域网只读，本机 127.0.0.1 仍可保存
      -ReadOnlyAll 完全只读，任何来源都不能保存（含本机）
      -Token      设置后，POST /api/save 必须携带 X-KB-Token 头

.EXAMPLE
    .\Start-HttpServer.ps1 -Port 8080
    .\Start-HttpServer.ps1 -Port 8080 -Lan -ReadOnly
        -> 局域网只能看，本机照常编辑保存
    .\Start-HttpServer.ps1 -Port 8080 -Lan -ReadOnlyAll
        -> 所有人都只能看
    .\Start-HttpServer.ps1 -Port 8080 -Lan -Token "s3cret"
#>
param(
    [int]$Port = 8080,
    [string]$Directory = "..\html_note2",
    [switch]$Lan,
    [switch]$ReadOnly,
    [switch]$ReadOnlyAll,
    [string]$Token = ""
)

$ErrorActionPreference = 'Continue'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# ---------------------------------------------------------------
# 路径解析
# ---------------------------------------------------------------
if ([System.IO.Path]::IsPathRooted($Directory)) {
    $dirCandidate = $Directory
} elseif ($ScriptDir) {
    $dirCandidate = Join-Path $ScriptDir $Directory
} else {
    $dirCandidate = $Directory
}
if (-not (Test-Path $dirCandidate)) {
    Write-Host "ERROR: Directory not found: $dirCandidate" -ForegroundColor Red
    exit 1
}
$SiteRoot = (Resolve-Path $dirCandidate).Path.TrimEnd('\')
$NotesDir = Join-Path $SiteRoot 'notes'

# ---------------------------------------------------------------
# MIME 类型
# ---------------------------------------------------------------
$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".htm"  = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".mjs"  = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".gif"  = "image/gif"
    ".webp" = "image/webp"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
    ".woff" = "font/woff"
    ".woff2"= "font/woff2"
    ".ttf"  = "font/ttf"
    ".otf"  = "font/otf"
    ".pdf"  = "application/pdf"
    ".txt"  = "text/plain; charset=utf-8"
    ".md"   = "text/markdown; charset=utf-8"
    ".xml"  = "application/xml; charset=utf-8"
    ".mp3"  = "audio/mpeg"
    ".mp4"  = "video/mp4"
    ".webm" = "video/webm"
    ".bin"  = "application/octet-stream"
    ".zip"  = "application/zip"
}

function Get-MimeType {
    param([string]$FilePath)
    $ext = [System.IO.Path]::GetExtension($FilePath).ToLower()
    if ($MimeTypes.ContainsKey($ext)) { return $MimeTypes[$ext] }
    return "application/octet-stream"
}

function Test-IsLoopbackClient {
    param($Request)
    try {
        $ip = [string]$Request.RemoteEndPoint.Address
        return ($ip -eq '127.0.0.1' -or $ip -eq '::1' -or $ip -like '::ffff:127.*' -or $ip -like '127.*')
    } catch {
        return $false
    }
}

function Format-FileSize {
    param([long]$Size)
    if ($Size -lt 1KB) { return "$Size B" }
    if ($Size -lt 1MB) { return "{0:N2} KB" -f ($Size / 1KB) }
    if ($Size -lt 1GB) { return "{0:N2} MB" -f ($Size / 1MB) }
    return "{0:N2} GB" -f ($Size / 1GB)
}

# ---------------------------------------------------------------
# 网络地址
# ---------------------------------------------------------------
function Get-LocalIPv4Addresses {
    $result = @()
    try {
        $adapters = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
        foreach ($adapter in $adapters) {
            if ($adapter.OperationalStatus -ne 'Up') { continue }
            if ($adapter.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
            $props = $adapter.GetIPProperties()
            foreach ($addr in $props.UnicastAddresses) {
                if ($addr.Address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { continue }
                $ip = $addr.Address.ToString()
                if ($ip -notlike '127.*' -and $ip -notlike '169.254.*') { $result += $ip }
            }
        }
    } catch { }
    return $result
}

# ---------------------------------------------------------------
# frontmatter 解析
# ---------------------------------------------------------------
function Get-NoteMeta {
    param([string]$Path)
    $meta = @{}
    try {
        $lines = @(Get-Content -LiteralPath $Path -Encoding UTF8 -TotalCount 60 -ErrorAction Stop)
    } catch { return $meta }
    if ($lines.Count -eq 0) { return $meta }
    if ($lines[0].Trim() -ne '---') { return $meta }
    for ($i = 1; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        if ($line.Trim() -eq '---') { break }
        if ($line -match '^\s*([A-Za-z0-9_]+)\s*:\s*(.*)$') {
            $key = $Matches[1]
            $val = $Matches[2].Trim()
            if ($val -match '^\[(.*)\]$') {
                $items = @()
                foreach ($p in ($Matches[1] -split ',')) {
                    $p = $p.Trim().Trim('"').Trim("'")
                    if ($p -ne '') { $items += $p }
                }
                $meta[$key] = $items
            } else {
                $meta[$key] = $val.Trim('"').Trim("'")
            }
        }
    }
    return $meta
}

function Get-NotesIndex {
    if (-not (Test-Path $NotesDir)) { return @() }
    $items = @()
    $files = @(Get-ChildItem -LiteralPath $NotesDir -Filter '*.md' -File -ErrorAction SilentlyContinue | Sort-Object Name)
    foreach ($f in $files) {
        $meta = Get-NoteMeta $f.FullName
        $id = $f.BaseName
        if ($meta.ContainsKey('id') -and $meta['id']) { $id = [string]$meta['id'] }
        $title = $f.BaseName
        if ($meta.ContainsKey('title') -and $meta['title']) { $title = [string]$meta['title'] }
        $category = '未分类'
        if ($meta.ContainsKey('category') -and $meta['category']) { $category = [string]$meta['category'] }
        $tags = @()
        if ($meta.ContainsKey('tags')) { $tags = @($meta['tags']) }
        $updateTime = $f.LastWriteTime.ToString('yyyy-MM-dd')
        if ($meta.ContainsKey('updateTime') -and $meta['updateTime']) { $updateTime = [string]$meta['updateTime'] }
        $items += [PSCustomObject]@{
            id         = $id
            title      = $title
            category   = $category
            tags       = $tags
            updateTime = $updateTime
            path       = "notes/$($f.Name)"
            size       = $f.Length
        }
    }
    return $items
}

# ---------------------------------------------------------------
# 路径安全
# ---------------------------------------------------------------
function Resolve-SafePath {
    param([string]$Relative, [string]$Base, [string]$Root)
    if ([string]::IsNullOrWhiteSpace($Relative)) { return $null }
    # 拒绝任何绝对路径 / 盘符 / UNC
    if ($Relative -match '^[A-Za-z]:' -or $Relative.StartsWith('\\')) { return $null }
    $combined = [System.IO.Path]::GetFullPath((Join-Path $Base $Relative))
    $rootFull = [System.IO.Path]::GetFullPath($Root).TrimEnd('\')
    # 关键：必须以 根目录 + 分隔符 开头，防止 html_note2_backup 这类前缀绕过
    if (-not $combined.StartsWith($rootFull + [System.IO.Path]::DirectorySeparatorChar)) { return $null }
    return $combined
}

# ---------------------------------------------------------------
# 响应helper
# ---------------------------------------------------------------
function Write-Bytes {
    param($Response, [byte[]]$Bytes, [string]$ContentType, [int]$StatusCode = 200)
    $Response.StatusCode = $StatusCode
    $Response.ContentType = $ContentType
    $Response.ContentLength64 = $Bytes.Length
    try { $Response.OutputStream.Write($Bytes, 0, $Bytes.Length) } catch { }
    try { $Response.Close() } catch { }
}

function Write-Text {
    param($Response, [string]$Text, [string]$ContentType = "text/plain; charset=utf-8", [int]$StatusCode = 200)
    Write-Bytes $Response ([System.Text.Encoding]::UTF8.GetBytes($Text)) $ContentType $StatusCode
}

function Write-Json {
    param($Response, $Object, [int]$StatusCode = 200)
    $json = ConvertTo-Json -InputObject $Object -Depth 6 -Compress
    Write-Text $Response $json "application/json; charset=utf-8" $StatusCode
}

function Write-Error {
    param($Response, [int]$StatusCode, [string]$Message)
    $body = ConvertTo-Json -InputObject @{ error = $Message; code = $StatusCode } -Compress
    Write-Text $Response $body "application/json; charset=utf-8" $StatusCode
}

# ---------------------------------------------------------------
# 目录列表
# ---------------------------------------------------------------
function Get-DirectoryListingHtml {
    param([string]$DirPath, [string]$UrlPath)
    $files = Get-ChildItem -Path $DirPath -Force | Where-Object { $_.Name -notlike ".*" }
    $parentLink = ""
    if ($UrlPath -ne "/") {
        $parentUrl = $UrlPath.TrimEnd('/')
        $idx = $parentUrl.LastIndexOf('/')
        $parentUrl = if ($idx -gt 0) { $parentUrl.Substring(0, $idx) + '/' } else { '/' }
        $parentLink = "<div class='parent-link'><a href='$parentUrl'>← 上级目录</a></div>"
    }
    $fileEntries = @()
    foreach ($f in $files) {
        $isDir = $f.PSIsContainer
        $icon = if ($isDir) { "📁" } else { "📄" }
        $size = if ($isDir) { "" } else { " (" + (Format-FileSize $f.Length) + ")" }
        $link = [System.Web.HttpUtility]::UrlEncode($f.Name)
        $fileEntries += "<tr><td class='name'>$icon <a href='$link'>$([System.Net.WebUtility]::HtmlEncode($f.Name))</a>$size</td><td class='info'>$([System.Net.WebUtility]::HtmlEncode($f.LastWriteTime.ToString('yyyy-MM-dd HH:mm')))</td></tr>"
    }
    $html = "<!DOCTYPE html><html lang='zh-CN'><head><meta charset='utf-8'><title>目录列表</title><style>"
    $html += "body{font-family:'Segoe UI','Microsoft YaHei',sans-serif;background:#f5f5f5;padding:20px;color:#333}"
    $html += "h1{font-size:20px;border-bottom:2px solid #4CAF50;padding-bottom:10px}"
    $html += "table{width:100%;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.1)}"
    $html += "th,td{padding:12px 15px;text-align:left;border-bottom:1px solid #eee}th{background:#4CAF50;color:#fff}"
    $html += "a{color:#2196F3;text-decoration:none}a:hover{text-decoration:underline}"
    $html += ".parent-link{margin:14px 0}.info{color:#888;font-size:13px}"
    $html += "</style></head><body><h1>目录列表</h1>$parentLink<table><thead><tr><th>名称</th><th>修改时间</th></tr></thead><tbody>"
    $html += ($fileEntries -join "")
    $html += "</tbody></table><div style='margin-top:20px;color:#999;font-size:12px'>PowerShell 知识库服务器 | 端口 $Port</div></body></html>"
    return $html
}

# ---------------------------------------------------------------
# 保存接口
# ---------------------------------------------------------------
function Save-NoteFile {
    param($Request, $Response)
    # 写权限判定：
    #   -ReadOnlyAll      -> 谁都不能写
    #   -ReadOnly 且没开局域网 -> 谁都不能写（此时只有本机可达）
    #   -ReadOnly + -Lan  -> 只有本机（回环地址）能写，局域网只读
    $isLocal = Test-IsLoopbackClient $Request
    if ($script:kbFullReadOnly) {
        Write-Error $Response 403 "服务器处于完全只读模式，不允许写入（本机同样受限）。"
        return
    }
    if ($ReadOnly -and -not $isLocal) {
        Write-Error $Response 403 "局域网只读模式：只有本机（127.0.0.1）可以保存，来自 $($Request.RemoteEndPoint.Address) 的写入被拒绝。"
        return
    }
    if ($Token) {
        $provided = $Request.Headers['X-KB-Token']
        if (-not $provided -or $provided -ne $Token) {
            Write-Error $Response 401 "写接口令牌无效或缺失（需要 X-KB-Token 头）。"
            return
        }
    }
    # 读取请求体
    $len = 0
    try { $len = [int]$Request.ContentLength64 } catch { $len = 0 }
    if ($len -le 0 -or $len -gt 5MB) {
        Write-Error $Response 400 "请求体长度非法（$len）。"
        return
    }
    $buf = New-Object byte[] $len
    $read = 0
    try {
        while ($read -lt $len) {
            $n = $Request.InputStream.Read($buf, $read, $len - $read)
            if ($n -le 0) { break }
            $read += $n
        }
    } catch {
        Write-Error $Response 400 "读取请求体失败：$($_.Exception.Message)"
        return
    }
    $body = [System.Text.Encoding]::UTF8.GetString($buf, 0, $read)
    try { $payload = $body | ConvertFrom-Json } catch {
        Write-Error $Response 400 "JSON 解析失败：$($_.Exception.Message)"
        return
    }
    $relPath = [string]$payload.path
    $content = [string]$payload.content
    if ([string]::IsNullOrWhiteSpace($relPath)) {
        Write-Error $Response 400 "缺少 path 字段。"
        return
    }
    # 只允许 notes/ 下的 .md 文件，且不含子目录
    if ($relPath -notmatch '^notes/[A-Za-z0-9_\u4e00-\u9fa5][A-Za-z0-9_.\-\u4e00-\u9fa5]*\.md$') {
        Write-Error $Response 400 "非法路径：$relPath（只允许 notes/ 目录下的 .md 文件）"
        return
    }
    $target = Resolve-SafePath -Relative $relPath -Base $SiteRoot -Root $SiteRoot
    if ($null -eq $target) {
        Write-Error $Response 403 "路径越界，已拒绝。"
        return
    }
    $notesRoot = [System.IO.Path]::GetFullPath($NotesDir).TrimEnd('\')
    if (-not $target.StartsWith($notesRoot + [System.IO.Path]::DirectorySeparatorChar)) {
        Write-Error $Response 403 "只允许写入 notes/ 目录。"
        return
    }
    try {
        $dir = Split-Path -Parent $target
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        # 原子写：先写临时文件再替换，避免中途失败损坏原文件
        $tmp = "$target.tmp"
        [System.IO.File]::WriteAllText($tmp, $content, (New-Object System.Text.UTF8Encoding($false)))
        Move-Item -LiteralPath $tmp -Destination $target -Force
    } catch {
        Write-Error $Response 500 "写入失败：$($_.Exception.Message)"
        return
    }
    Write-Json $Response @{ ok = $true; path = $relPath; bytes = ([System.Text.Encoding]::UTF8.GetByteCount($content)); savedAt = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') }
}

# ---------------------------------------------------------------
# 启动
# ---------------------------------------------------------------
$lanIPs = @()
if ($Lan) { $lanIPs = @(Get-LocalIPv4Addresses) }

# 提权启动时窗口常常开在后台，Windows 不会重绘，表现为"横幅不显示，
# 按一下回车才出来"。让本进程（此时已是管理员）把自己的窗口切到前台。
try {
    Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction SilentlyContinue
    [Microsoft.VisualBasic.Interaction]::AppActivate($PID) | Out-Null
} catch { }

$prefixes = @()
if ($Lan -and $lanIPs.Count -gt 0) {
    foreach ($ip in $lanIPs) { $prefixes += "http://${ip}:$Port/" }
    $prefixes += "http://127.0.0.1:$Port/"
} else {
    $prefixes += "http://127.0.0.1:$Port/"
}

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "  本地知识库 HTTP 服务器" -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ("  站点根目录 : " + $SiteRoot) -ForegroundColor White
Write-Host ("  笔记目录   : " + $(if (Test-Path $NotesDir) { $NotesDir } else { "$NotesDir (不存在)" })) -ForegroundColor White
if ($Lan -and $lanIPs.Count -gt 0) {
    Write-Host "  访问范围   : 本机 + 局域网" -ForegroundColor Yellow
} else {
    Write-Host "  访问范围   : 仅本机 127.0.0.1" -ForegroundColor Yellow
}
if ($ReadOnlyAll) {
    Write-Host "  写权限     : 完全只读（本机也不能保存）" -ForegroundColor Yellow
} elseif ($ReadOnly -and $Lan) {
    Write-Host "  写权限     : 局域网只读 / 本机可保存" -ForegroundColor Yellow
} elseif ($ReadOnly) {
    Write-Host "  写权限     : 只读（保存接口已禁用）" -ForegroundColor Yellow
} else {
    Write-Host "  写权限     : 允许保存" -ForegroundColor Green
}
if ($Token) {
    Write-Host "  写令牌     : 已启用（需 X-KB-Token 头）" -ForegroundColor Yellow
}
Write-Host "--------------------------------------------------------------" -ForegroundColor DarkGray
Write-Host ("  本机访问   : http://127.0.0.1:$Port/") -ForegroundColor Green
if ($Lan -and $lanIPs.Count -gt 0) {
    foreach ($ip in $lanIPs) {
        Write-Host ("  局域网访问 : http://${ip}:$Port/") -ForegroundColor Green
    }
} else {
    Write-Host "  局域网访问 : 未开启（server.bat --lan 可开启）" -ForegroundColor DarkGray
}
Write-Host "--------------------------------------------------------------" -ForegroundColor DarkGray
Write-Host "  停止服务：按 Q 或 Esc（Ctrl+C 也可以，之后按 Y 确认）" -ForegroundColor White
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""

# 强制刷一次控制台，避免文字停在缓冲区里不显示
try { [Console]::Out.Flush() } catch { }
try {
    # 提权窗口启动时 Windows 可能推迟绘制，文字要等下一次输入才出现。
    # 让窗口失效并立即重绘，可以把内容直接画出来。
    Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool InvalidateRect(System.IntPtr h, System.IntPtr r, bool e); [DllImport("user32.dll")] public static extern bool UpdateWindow(System.IntPtr h); [DllImport("kernel32.dll")] public static extern System.IntPtr GetConsoleWindow();' -Name 'KbRepaint' -Namespace 'KbRepaint' -ErrorAction SilentlyContinue
    $hwnd = [KbRepaint.KbRepaint]::GetConsoleWindow()
    if ($hwnd -ne [System.IntPtr]::Zero) {
        [void][KbRepaint.KbRepaint]::InvalidateRect($hwnd, [System.IntPtr]::Zero, $true)
        [void][KbRepaint.KbRepaint]::UpdateWindow($hwnd)
    }
} catch { }

$listener = New-Object System.Net.HttpListener
foreach ($p in $prefixes) {
    try { $listener.Prefixes.Add($p) } catch {
        Write-Host "ERROR: 无法添加监听前缀 $p : $($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }
}
try {
    $listener.Start()
} catch {
    $msg = $_.Exception.Message
    if ($msg -match 'denied|拒绝') {
        Write-Host "ERROR: 绑定监听地址失败（Access is denied）" -ForegroundColor Red
        if ($Lan) {
            Write-Host "      Windows 的 HTTP.SYS 要求绑定局域网 IP 必须具备管理员权限。" -ForegroundColor Yellow
            Write-Host "      请改用：server.bat --lan        （会自动申请管理员权限）" -ForegroundColor Yellow
        } else {
            Write-Host "      请确认没有其他程序占用该端口，或换一个端口。" -ForegroundColor Yellow
            Write-Host "      例如：server.bat 8081" -ForegroundColor Yellow
        }
    } else {
        Write-Host "ERROR: 无法启动服务器（端口 $Port 可能被占用）：$msg" -ForegroundColor Red
        Write-Host "TIP: 换一个端口，例如  server.bat 8081" -ForegroundColor Yellow
    }
    exit 1
}

$script:kbStop = $false
$script:kbCanReadKeys = $true
try { $null = [Console]::KeyAvailable } catch { $script:kbCanReadKeys = $false }

# 供 /api/meta 与写权限判定复用
$script:kbFullReadOnly = $ReadOnlyAll -or ($ReadOnly -and -not $Lan)

while ($listener.IsListening) {
    # 用 GetContextAsync + 200ms 轮询，代替阻塞的 GetContext()。
    # 阻塞调用期间 PowerShell 收不到 Ctrl+C（要等下一个请求进来才有机会响应），
    # 表现就是"按了 Ctrl+C 停不下来"。定期交还一次控制权即可正常中断。
    $ctxTask = $listener.GetContextAsync()
    while (-not $ctxTask.Wait(200)) {
        if (-not $listener.IsListening) { break }
        # 顺手支持按 Q / Esc 退出（控制台不可读键盘时自动跳过）
        if ($script:kbCanReadKeys) {
            try {
                while ([Console]::KeyAvailable) {
                    $k = [Console]::ReadKey($true)
                    if ($k.Key -eq 'Q' -or $k.Key -eq 'Escape') { $script:kbStop = $true; break }
                }
            } catch { $script:kbCanReadKeys = $false }
        }
        if ($script:kbStop) { break }
    }
    if ($script:kbStop -or -not $ctxTask.IsCompleted) { break }

    $context = $null
    try { $context = $ctxTask.Result } catch { continue }
    if ($null -eq $context) { continue }

    $request  = $context.Request
    $response = $context.Response
    $urlPath  = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
    $method   = $request.HttpMethod.ToUpper()

    $clientIp = $request.RemoteEndPoint.Address.ToString()
    $stamp    = Get-Date -Format "HH:mm:ss"

    try {
        # ---- API 路由 ----
        if ($urlPath -eq '/api/notes' -and $method -eq 'GET') {
            $items = @(Get-NotesIndex)
            if ($items.Count -eq 0) {
                Write-Json $Response @()
            } else {
                Write-Json $Response $items
            }
            Write-Host "[$stamp] $clientIp GET /api/notes -> $($items.Count) 篇" -ForegroundColor DarkGray
            continue
        }
        # 前端用来显示当前服务器的权限状态（是否需要令牌、是否只读）
        if ($urlPath -eq '/api/meta' -and $method -eq 'GET') {
            Write-Json $Response @{
                tokenRequired = [bool]($Token -ne '')
                readOnlyAll   = [bool]$script:kbFullReadOnly
                lan           = [bool]$Lan
                localClient   = (Test-IsLoopbackClient $request)
            }
            Write-Host "[$stamp] $clientIp GET /api/meta" -ForegroundColor DarkGray
            continue
        }
        if ($urlPath -eq '/api/save') {
            if ($method -ne 'POST') {
                Write-Error $Response 405 "该接口只接受 POST。"
            } else {
                Save-NoteFile -Request $request -Response $response
            }
            Write-Host "[$stamp] $clientIp POST /api/save" -ForegroundColor DarkGray
            continue
        }

        # ---- 静态文件 ----
        $rel = $urlPath.TrimStart('/')
        if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'index.html' }
        $filePath = Resolve-SafePath -Relative $rel -Base $SiteRoot -Root $SiteRoot
        if ($null -eq $filePath) {
            Write-Bytes $response ([System.Text.Encoding]::UTF8.GetBytes("403 Forbidden")) "text/plain; charset=utf-8" 403
            Write-Host "[$stamp] $clientIp GET $urlPath -> 403 (路径越界)" -ForegroundColor Red
            continue
        }
        if (Test-Path -LiteralPath $filePath -PathType Container) {
            $indexPath = Join-Path $filePath 'index.html'
            if (Test-Path -LiteralPath $indexPath) {
                $filePath = $indexPath
            } else {
                $html = Get-DirectoryListingHtml -DirPath $filePath -UrlPath $urlPath
                Write-Text $response $html "text/html; charset=utf-8" 200
                Write-Host "[$stamp] $clientIp GET $urlPath -> 目录列表" -ForegroundColor DarkGray
                continue
            }
        }
        if (Test-Path -LiteralPath $filePath -PathType Leaf) {
            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            Write-Bytes $response $bytes (Get-MimeType $filePath) 200
            Write-Host "[$stamp] $clientIp GET $urlPath -> $(Format-FileSize $bytes.Length)" -ForegroundColor DarkGray
        } else {
            Write-Bytes $response ([System.Text.Encoding]::UTF8.GetBytes("404 Not Found")) "text/plain; charset=utf-8" 404
            Write-Host "[$stamp] $clientIp GET $urlPath -> 404" -ForegroundColor DarkGray
        }
    } catch {
        try {
            $errBody = ConvertTo-Json -InputObject @{ error = $_.Exception.Message } -Compress
            Write-Text $response $errBody "application/json; charset=utf-8" 500
        } catch { }
        Write-Host "[$stamp] $clientIp $method $urlPath -> 500 $($_.Exception.Message)" -ForegroundColor Red
    }
}

try { $listener.Stop(); $listener.Close() } catch { }
