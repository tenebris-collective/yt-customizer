# Draws the extension icon (a dark rounded square with a 3x2 grid of video tiles, one red)
# and saves it in the four sizes browsers ask for.
#   powershell -File tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path (Split-Path $PSScriptRoot -Parent) "extension\icons"
New-Item -ItemType Directory -Force $outDir | Out-Null

function New-RoundedRect([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

function New-Icon([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = $size / 128.0
    $bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 24, 24, 24))
    $tile = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 241, 241, 241))
    $red = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 78, 69))

    $back = New-RoundedRect 0 0 $size $size (28 * $s)
    $g.FillPath($bg, $back)

    # 3 columns x 2 rows of tiles, 16:9-ish, centred
    $tw = 28 * $s; $th = 20 * $s; $gap = 8 * $s
    $left = ($size - (3 * $tw + 2 * $gap)) / 2
    $top = ($size - (2 * $th + $gap)) / 2
    for ($row = 0; $row -lt 2; $row++) {
        for ($col = 0; $col -lt 3; $col++) {
            $x = $left + $col * ($tw + $gap)
            $y = $top + $row * ($th + $gap)
            $path = New-RoundedRect $x $y $tw $th ([Math]::Max(1.0, 5 * $s))
            $brush = $tile
            if ($row -eq 0 -and $col -eq 0) { $brush = $red }
            $g.FillPath($brush, $path)
            $path.Dispose()
        }
    }

    $g.Dispose()
    $file = Join-Path $outDir "icon-$size.png"
    $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    "saved $file"
}

foreach ($size in 16, 32, 48, 128) { New-Icon $size }
