param([switch]$UseExistingBuild)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (!$UseExistingBuild) { & (Join-Path $PSScriptRoot 'Build.ps1') }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$exe = Get-Item -LiteralPath (Join-Path $root 'Codex-StarryLibrary.exe')
$v = $exe.VersionInfo
$name = 'Codex-StarryLibrary-v{0}.{1}.{2}-win-x64' -f $v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart
$dist = Join-Path $root 'dist'
[void][IO.Directory]::CreateDirectory($dist)
$file = Join-Path $dist "$name.zip"
$temp = Join-Path $dist ("$name-" + [Guid]::NewGuid().ToString('N') + '.tmp')
# Always use a file list. Never add logs, installed shortcuts, desktop data or test captures.
$items = @(
    'Codex-StarryLibrary.exe',
    'portable/使用说明.txt','portable/壁纸设置.cmd','portable/仅预览启动动画.cmd','portable/环境检查.cmd',
    'theme/星夜-深色.txt','theme/月白-浅色.txt',
    'winter-road/雪落长街-3840x2160.png',
    'embedded/host.mjs','embedded/start-menu.mjs','embedded/client.mjs','embedded/surface.mjs','embedded/renderer.mjs',
    'embedded/layer.js','embedded/layer.css','embedded/winter-art.js'
)
foreach ($item in $items) {
    if (!(Test-Path -LiteralPath (Join-Path $root $item) -PathType Leaf)) { throw "File missing: $item" }
}
$zip = [IO.Compression.ZipFile]::Open($temp, [IO.Compression.ZipArchiveMode]::Create, [Text.Encoding]::UTF8)
try {
    foreach ($item in $items) {
        $entry = $name + '/' + ($item -replace '^portable/','')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip, (Join-Path $root $item), $entry, [IO.Compression.CompressionLevel]::Optimal)
    }
} finally {
    $zip.Dispose()
}
# Check all payload hashes before replacing the previous archive.
$zip = [IO.Compression.ZipFile]::OpenRead($temp)
try {
    if ($zip.Entries.Count -ne $items.Count) { throw 'Unexpected number of entries' }
    foreach ($item in $items) {
        $entry = $zip.GetEntry($name + '/' + ($item -replace '^portable/',''))
        $stream = $entry.Open()
        try { $actual = (Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash }
        finally { $stream.Dispose() }
        if ($actual -ne (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $root $item)).Hash) {
            throw "Invalid archive entry: $item"
        }
    }
} finally {
    $zip.Dispose()
}
Move-Item -LiteralPath $temp -Destination $file -Force
$hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$file.sha256", "$hash  $name.zip`n", [Text.Encoding]::ASCII)
Write-Output "$file ($($items.Count) files)"
Write-Output $hash
