$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$exe = Join-Path $PSScriptRoot '..\Codex-StarryLibrary.exe'
$painting = Join-Path $PSScriptRoot '..\assets\StarryLibrary-3840x2160.png'
$render = Join-Path $PSScriptRoot 'layout-3840x2160.png'
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($exe))
$resources = @($assembly.GetManifestResourceNames())
$expected = @{
    'Tracing.bin'='strokes\tracing.bin'; 'Type.bin'='type.deflate'
    'Ink.bin'='strokes\ink.deflate'; 'Field.bin'='strokes\field.deflate'
    'Library.cso'='Library.cso'; 'Triangle.cso'='Triangle.cso'
}
if ($resources.Count -ne ($expected.Count + 1) -or $resources -notcontains 'Painting.png') { throw 'Unexpected embedded resource list' }
foreach ($name in $expected.Keys) {
    $trace = $assembly.GetManifestResourceStream($name)
    if (!$trace) { throw "Missing $name" }
    try {
        if ((Get-FileHash -Algorithm SHA256 -InputStream $trace).Hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $PSScriptRoot $expected[$name])).Hash) { throw "Unexpected data in $name" }
    } finally { $trace.Dispose() }
}
$stream = $assembly.GetManifestResourceStream('Painting.png')
try {
    $embeddedHash = (Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash
} finally { $stream.Dispose() }
if ($embeddedHash -ne (Get-FileHash -LiteralPath $painting -Algorithm SHA256).Hash) {
    throw 'The launcher has a different artwork resource'
}
$source = [Drawing.Bitmap]::new($painting)
$output = [Drawing.Bitmap]::new($render)
try {
    if ($source.Width -ne 3840 -or $source.Height -ne 2160 -or $source.Size -ne $output.Size) {
        throw 'Invalid native frame'
    }
    $sampled = 0
    $different = 0
    $maxDelta = 0
    # The face, hair and horns have no dynamic overlays. Sample across this
    # region to catch half-pixel offsets or use of a downsampled intermediate.
    for ($y=125; $y -lt 1000; $y+=7) {
        for ($x=2420; $x -lt 3190; $x+=7) {
            $a=$source.GetPixel($x,$y)
            $b=$output.GetPixel($x,$y)
            $sampled++
            if ($a.ToArgb() -ne $b.ToArgb()) {
                $different++
                foreach ($delta in @(($a.R-$b.R),($a.G-$b.G),($a.B-$b.B))) {
                    $maxDelta=[Math]::Max($maxDelta,[Math]::Abs($delta))
                }
            }
        }
    }
    Write-Output "3840x2160. Identical embedded file SHA-256 $embeddedHash. Native frame samples $sampled, different $different, max channel delta $maxDelta."
    if ($maxDelta -gt 2) {throw 'Unexpected artwork filtering or an overlay in the sample region'}
} finally {
    $output.Dispose()
    $source.Dispose()
}
