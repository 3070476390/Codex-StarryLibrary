param([switch]$WithTests)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
try {
    foreach ($file in @('embedded/build.mjs','source/theme/build.mjs','winter-road/preview-motion/build.mjs')) {
        & node $file
        if ($LASTEXITCODE -ne 0) { throw "Failed to build $file" }
    }
    & .\launcher\Build.ps1 -WithTests:$WithTests
} finally {
    Pop-Location
}
