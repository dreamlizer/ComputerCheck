$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

function New-RoundedPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $Radius * 2
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$buildDir = Join-Path $root "build"
if (-not (Test-Path $buildDir)) {
  New-Item -ItemType Directory -Path $buildDir | Out-Null
}

$size = 256
$bitmap = New-Object System.Drawing.Bitmap $size, $size
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

$bodyBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(16, 18, 18))
$screenBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(33, 38, 38))
$baseBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(18, 21, 21))
$dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(210, 60, 77))
$stroke = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(224, 32, 36, 36), 3)

$graphics.Clear([System.Drawing.Color]::Transparent)

$bodyPath = New-RoundedPath -X 40 -Y 48 -Width 176 -Height 124 -Radius 18
$screenPath = New-RoundedPath -X 54 -Y 62 -Width 148 -Height 96 -Radius 10
$basePath = New-RoundedPath -X 26 -Y 180 -Width 204 -Height 22 -Radius 11

$graphics.FillPath($bodyBrush, $bodyPath)
$graphics.FillPath($screenBrush, $screenPath)
$graphics.FillPath($baseBrush, $basePath)
$graphics.DrawPath($stroke, $bodyPath)
$graphics.DrawPath($stroke, $basePath)
$graphics.FillEllipse($dotBrush, 183, 74, 14, 14)

$iconPng = Join-Path $buildDir "icon.png"
$iconIco = Join-Path $buildDir "icon.ico"
$iconSvg = Join-Path $buildDir "icon.svg"

$bitmap.Save($iconPng, [System.Drawing.Imaging.ImageFormat]::Png)
$icon = [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
$stream = [System.IO.File]::Create($iconIco)
try {
  $icon.Save($stream)
} finally {
  $stream.Dispose()
}

$svg = @'
<svg viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
  <rect x="40" y="48" width="176" height="124" rx="18" fill="#101212" stroke="#202424" stroke-width="3"/>
  <rect x="54" y="62" width="148" height="96" rx="10" fill="#212626"/>
  <rect x="26" y="180" width="204" height="22" rx="11" fill="#121515" stroke="#202424" stroke-width="3"/>
  <circle cx="190" cy="81" r="7" fill="#d23c4d"/>
</svg>
'@
[System.IO.File]::WriteAllText($iconSvg, $svg, (New-Object System.Text.UTF8Encoding($false)))

$bodyPath.Dispose()
$screenPath.Dispose()
$basePath.Dispose()
$stroke.Dispose()
$dotBrush.Dispose()
$baseBrush.Dispose()
$screenBrush.Dispose()
$bodyBrush.Dispose()
$graphics.Dispose()
$bitmap.Dispose()
$icon.Dispose()

Write-Host "[icon] generated $iconPng"
Write-Host "[icon] generated $iconIco"
Write-Host "[icon] generated $iconSvg"
