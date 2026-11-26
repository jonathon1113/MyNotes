# PowerShell HTTP 服务器

param(
    [int]$Port = 8080,
    [string]$Directory = "..\html_note"
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

if ([System.IO.Path]::IsPathRooted($Directory)) {
    $Directory = $Directory
} elseif ($ScriptDir) {
    $Directory = Join-Path $ScriptDir $Directory
}

if (Test-Path $Directory) {
    $Directory = (Resolve-Path $Directory).Path
}

$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".htm"  = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".mjs"  = "application/javascript; charset=utf-8"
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
    ".md"   = "text/plain; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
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
    if ($MimeTypes.ContainsKey($ext)) {
        return $MimeTypes[$ext]
    }
    return "application/octet-stream"
}

function Format-FileSize {
    param([long]$Size)
    if ($Size -lt 1KB) { return "$Size B" }
    if ($Size -lt 1MB) { return "{0:N2} KB" -f ($Size / 1KB) }
    if ($Size -lt 1GB) { return "{0:N2} MB" -f ($Size / 1MB) }
    return "{0:N2} GB" -f ($Size / 1GB)
}

function Get-LocalIpAddress {
    try {
        $addresses = @()
        $adapters = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
        foreach ($adapter in $adapters) {
            if ($adapter.OperationalStatus -eq "Up" -and $adapter.NetworkInterfaceType -ne [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) {
                $ipProps = $adapter.GetIPProperties()
                foreach ($addr in $ipProps.UnicastAddresses) {
                    if ($addr.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) {
                        $addresses += $addr.Address.ToString()
                    }
                }
            }
        }
        if ($addresses.Count -gt 0) {
            return $addresses[0]
        }
        return "127.0.0.1"
    }
    catch {
        return "127.0.0.1"
    }
}

function Get-DirectoryListingHtml {
    param([string]$DirPath, [string]$UrlPath)
    
    $files = Get-ChildItem -Path $DirPath -Force | Where-Object { $_.Name -notlike ".*" }
    
    $parentLink = ""
    if ($UrlPath -ne "/") {
        $parentUrl = $UrlPath.TrimEnd('/')
        $lastSlash = $parentUrl.LastIndexOf('/')
        if ($lastSlash -gt 0) {
            $parentUrl = $parentUrl.Substring(0, $lastSlash)
        } else {
            $parentUrl = ""
        }
        $parentLink = "<div class='parent-link'><a href='$parentUrl'>返回上级目录</a></div>"
    }
    
    $fileEntries = @()
    foreach ($file in $files) {
        $name = $file.Name
        $isDir = $file.PSIsContainer
        $itemUrl = [System.Uri]::EscapeDataString($name) + $(if ($isDir) { "/" } else { "" })
        $displayName = $name + $(if ($isDir) { "/" } else { "" })
        
        if ($isDir) {
            $itemInfo = "[DIR]"
        } else {
            $itemInfo = Format-FileSize $file.Length
        }
        
        $fileEntries += "<tr><td class='name'><a href='$itemUrl'>$displayName</a></td><td class='info'>$itemInfo</td></tr>"
    }
    
    $html = "<!DOCTYPE html><html lang='zh-CN'><head><meta charset='UTF-8'><title>Directory Listing</title><style>"
    $html += "*{margin:0;padding:0;box-sizing:border-box}body{font-family:Segoe UI,Microsoft YaHei,sans-serif;background:#f5f5f5;padding:20px}"
    $html += "h1{color:#333;margin-bottom:20px;padding-bottom:10px;border-bottom:2px solid #4CAF50}"
    $html += ".path{color:#666;margin-bottom:15px}table{width:100%;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,0.1)}"
    $html += "th,td{padding:12px 15px;text-align:left}th{background:#4CAF50;color:#fff}tr:nth-child(even){background:#f9f9f9}tr:hover{background:#f0f0f0}"
    $html += ".name a{color:#2196F3;text-decoration:none}.name a:hover{text-decoration:underline}.info{color:#888}.parent-link{margin-bottom:15px}.parent-link a{color:#666;text-decoration:none}"
    $html += "</style></head><body><h1>Directory Listing</h1><div class='path'>$DirPath</div>$parentLink<table><thead><tr><th>Name</th><th>Size</th></tr></thead><tbody>"
    $html += $fileEntries -join ""
    $html += "</tbody></table><div style='margin-top:20px;color:#999;font-size:12px'>PowerShell HTTP Server | Port: $Port</div></body></html>"
    
    return $html
}

# 主服务器逻辑
if (-not (Test-Path $Directory)) {
    Write-Host "ERROR: Directory not found: $Directory" -ForegroundColor Red
    exit 1
}

$localIp = Get-LocalIpAddress

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "PowerShell HTTP Server Started" -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "Directory: $Directory" -ForegroundColor White
Write-Host "Local Access: http://127.0.0.1:$Port/" -ForegroundColor Green
Write-Host "Network Access: http://$localIp`:$Port/" -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop server" -ForegroundColor Yellow
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""

$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$Port/"

try {
    $listener.Prefixes.Add($prefix)
    $listener.Start()
}
catch {
    Write-Host "ERROR: Cannot start server on port $Port" -ForegroundColor Red
    Write-Host "TIP: Port may be in use, try another port" -ForegroundColor Yellow
    exit 1
}

while ($true) {
    try {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response
        
        $urlPath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
        
        if ($urlPath.StartsWith("/")) {
            $urlPath = $urlPath.Substring(1)
        }
        
        $filePath = Join-Path $Directory $urlPath
        $filePath = [System.IO.Path]::GetFullPath($filePath)
        
        $dirFullPath = [System.IO.Path]::GetFullPath($Directory)
        if (-not $filePath.StartsWith($dirFullPath)) {
            $response.StatusCode = 403
            $buffer = [System.Text.Encoding]::UTF8.GetBytes("403 Forbidden")
            $response.ContentLength64 = $buffer.Length
            $response.OutputStream.Write($buffer, 0, $buffer.Length)
            $response.Close()
            continue
        }
        
        $clientIp = $request.RemoteEndPoint.Address.ToString()
        $timestamp = Get-Date -Format "HH:mm:ss"
        Write-Host "[$timestamp] $clientIp `"$($request.Url.AbsolutePath)`"" -ForegroundColor Gray
        
        if (Test-Path $filePath -PathType Container) {
            $indexPath = Join-Path $filePath "index.html"
            if (Test-Path $indexPath) {
                $filePath = $indexPath
            } else {
                $html = Get-DirectoryListingHtml -DirPath $filePath -UrlPath $request.Url.AbsolutePath
                $buffer = [System.Text.Encoding]::UTF8.GetBytes($html)
                $response.ContentType = "text/html; charset=utf-8"
                $response.ContentLength64 = $buffer.Length
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
                $response.Close()
                continue
            }
        }
        
        if (Test-Path $filePath -PathType Leaf) {
            $mimeType = Get-MimeType $filePath
            $fileContent = [System.IO.File]::ReadAllBytes($filePath)
            $response.ContentType = $mimeType
            $response.ContentLength64 = $fileContent.Length
            $response.OutputStream.Write($fileContent, 0, $fileContent.Length)
            $response.Close()
        } else {
            $response.StatusCode = 404
            $buffer = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
            $response.ContentLength64 = $buffer.Length
            $response.OutputStream.Write($buffer, 0, $buffer.Length)
            $response.Close()
        }
    }
    catch {
        if ($_.Exception.Message -notlike "*closing*" -and $_.Exception.Message -notlike "*aborted*") {
            # 忽略关闭相关错误
        }
    }
}

$listener.Stop()
$listener.Close()