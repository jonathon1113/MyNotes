<#
.SYNOPSIS
    生成 MyNotes 的应用图标（app.ico）

.DESCRIPTION
    用 GDI+ 画一个「蓝底白文档 + 橙色小圆点」的图标，
    按 16 / 24 / 32 / 48 / 64 / 128 / 256 多个尺寸分别渲染，
    再打包成 ICO。

    条目格式：
      64 及以下  经典 BMP(DIB)，兼容性最好，任何程序都能读
      128 / 256  PNG，体积小，Vista+ 的资源管理器正常显示

    产物 html_note2\assets\app.ico 会被打进 exe（作为程序图标），
    同时也用作网页 favicon。
#>
param(
    [string]$Out = '',
    [int[]]$Sizes = @(16, 24, 32, 48, 64, 128, 256)
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($Out)) {
    $Out = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\html_note2\assets\app.ico'
}
$Out = [System.IO.Path]::GetFullPath($Out)

Add-Type -AssemblyName System.Drawing

function New-IconBitmap {
    param([int]$Size)

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = $Size / 256.0

    function RectF([double]$x, [double]$y, [double]$w, [double]$h) {
        return New-Object System.Drawing.RectangleF(
            [float]($x * $s), [float]($y * $s), [float]($w * $s), [float]($h * $s))
    }
    function RoundPath([double]$x, [double]$y, [double]$w, [double]$h, [double]$r) {
        $path = New-Object System.Drawing.Drawing2D.GraphicsPath
        $rr = $r * $s
        $path.AddArc((RectF $x $y $w $h), 0, 90)
        $path.AddArc((RectF $x ($y + $h - 2 * $r) $w (2 * $r)), 90, 90)
        $path.AddArc((RectF $x ($y + $h - 2 * $r) (2 * $r) (2 * $r)), 180, 90)
        $path.AddArc((RectF ($x + $w - 2 * $r) $y (2 * $r) (2 * $r)), 270, 90)
        return $path
    }

    # 背景：圆角方块 + 蓝色渐变
    $bgPath = RoundPath 12 12 232 232 56
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF(12, 12)),
        (New-Object System.Drawing.PointF(244, 244)),
        ([System.Drawing.Color]::FromArgb(255, 108, 214, 245)),
        ([System.Drawing.Color]::FromArgb(255, 25, 113, 194)))
    $g.FillPath($brush, $bgPath)
    $brush.Dispose(); $bgPath.Dispose()

    # 白色文档
    $docBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    $docPath = RoundPath 62 44 132 168 16
    $g.FillPath($docBrush, $docPath)
    $docBrush.Dispose(); $docPath.Dispose()

    # 文本行
    $lineBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 76, 110, 245))
    $g.FillRectangle($lineBrush, (RectF 84 84 88 14))
    $g.FillRectangle($lineBrush, (RectF 84 118 88 14))
    $g.FillRectangle($lineBrush, (RectF 84 152 56 14))
    $lineBrush.Dispose()

    # 橙色点缀
    $dot = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 240, 140, 0))
    $g.FillEllipse($dot, (RectF 150 150 34 34))
    $dot.Dispose()

    $g.Dispose()
    return $bmp
}

# 32bpp ARGB 位图 -> ICO 用的 DIB 条目（BITMAPINFOHEADER + BGRA + AND 掩码）
function ConvertTo-DibEntry {
    param([System.Drawing.Bitmap]$Bmp)

    $w = $Bmp.Width
    $h = $Bmp.Height
    $rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
    $lock = $Bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $stride = $lock.Stride
    $pixels = New-Object byte[] ($stride * $h)
    [System.Runtime.InteropServices.Marshal]::Copy($lock.Scan0, $pixels, 0, $pixels.Length)
    $Bmp.UnlockBits($lock)

    $rowBytes = $w * 4
    $xor = New-Object byte[] ($rowBytes * $h)
    for ($y = 0; $y -lt $h; $y++) {
        [Array]::Copy($pixels, ($y * $stride), $xor, (($h - 1 - $y) * $rowBytes), $rowBytes)
    }

    # AND 掩码：1 位/像素，每行按 4 字节对齐
    $andStride = [int]([Math]::Floor(($w + 31) / 32) * 4)
    $and = New-Object byte[] ($andStride * $h)
    for ($y = 0; $y -lt $h; $y++) {
        $srcRow = $h - 1 - $y
        for ($x = 0; $x -lt $w; $x++) {
            $alpha = $pixels[($srcRow * $stride) + ($x * 4) + 3]
            if ($alpha -ge 128) {
                $idx = ($y * $andStride) + [int]($x / 8)
                $and[$idx] = $and[$idx] -bor (0x80 -shr ($x % 8))
            }
        }
    }

    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    try {
        $bw.Write([Int32]40)          # biSize
        $bw.Write([Int32]$w)           # biWidth
        $bw.Write([Int32]($h * 2))     # biHeight（XOR + AND）
        $bw.Write([Int16]1)            # biPlanes
        $bw.Write([Int16]32)           # biBitCount
        $bw.Write([Int32]0)            # biCompression
        $bw.Write([Int32]0)            # biSizeImage
        $bw.Write([Int32]0)            # biXPelsPerMeter
        $bw.Write([Int32]0)            # biYPelsPerMeter
        $bw.Write([Int32]0)            # biClrUsed
        $bw.Write([Int32]0)            # biClrImportant
        $bw.Write($xor)
        $bw.Write($and)
        $bw.Flush()
        return $ms.ToArray()
    }
    finally {
        $bw.Dispose()
        $ms.Dispose()
    }
}

# ---- 渲染各尺寸 ----
# 64 及以下用经典 BMP(DIB)；128/256 用 PNG，体积小
$tmp = Join-Path $env:TEMP ('myicon_' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

$entries = @()
foreach ($size in $Sizes) {
    $bmp = New-IconBitmap -Size $size
    if ($size -le 64) {
        $data = ConvertTo-DibEntry -Bmp $bmp
        $bmp.Dispose()
        $kind = 'BMP'
    }
    else {
        $png = Join-Path $tmp ("icon_{0}.png" -f $size)
        $bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $data = [System.IO.File]::ReadAllBytes($png)
        $kind = 'PNG'
    }
    $entries += [PSCustomObject]@{ Size = $size; Data = $data }
    Write-Host ("    渲染 " + $size + "x" + $size + "  (" + $kind + ", " + $data.Length + " 字节)")
}

# ---- 打包 ICO（直接写文件流）----
$dir = Split-Path -Parent $Out
if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

$fs = [System.IO.File]::Create($Out)
$bw = New-Object System.IO.BinaryWriter($fs)
try {
    # ICONDIR
    $bw.Write([UInt16]0)                # reserved
    $bw.Write([UInt16]1)                # type = icon
    $bw.Write([UInt16]$entries.Count)

    # 每个条目的目录项
    $offset = 6 + 16 * $entries.Count
    foreach ($e in $entries) {
        $dim = 0
        if ($e.Size -lt 256) { $dim = $e.Size }
        $bw.Write([Byte]$dim)               # width
        $bw.Write([Byte]$dim)               # height
        $bw.Write([Byte]0)                  # 调色板数
        $bw.Write([Byte]0)                  # reserved
        $bw.Write([UInt16]1)                # planes
        $bw.Write([UInt16]32)               # bpp
        $bw.Write([UInt32]$e.Data.Length)   # 数据长度
        $bw.Write([UInt32]$offset)          # 偏移
        $offset += $e.Data.Length
    }

    # 图像数据
    foreach ($e in $entries) {
        $bw.Write([byte[]]$e.Data)
    }
    $bw.Flush()
}
finally {
    $bw.Dispose()
    $fs.Dispose()
}

$icoBytes = [System.IO.File]::ReadAllBytes($Out)
Write-Host ('  已生成图标: ' + $Out + '  (' + [math]::Round($icoBytes.Length / 1KB, 1) + ' KB, ' + $entries.Count + ' 个尺寸)') -ForegroundColor Green