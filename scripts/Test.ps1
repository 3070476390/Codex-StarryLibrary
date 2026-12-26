param([switch]$SkipBrowser)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location -LiteralPath $root
try {
    $launcher = Join-Path $root 'Codex-StarryLibrary.exe'
    if (!(Test-Path -LiteralPath 'launcher/ActivationTests.exe')) {
        throw 'First run scripts/Build.ps1 -WithTests'
    }
    foreach ($test in @('ActivationTests.exe','PlacementTests.exe')) {
        & (Join-Path 'launcher' $test)
        if ($LASTEXITCODE -ne 0) { throw "$test failed" }
    }
    foreach ($arguments in @('--check','--test-render 3840 2160')) {
        $process = Start-Process -FilePath $launcher -ArgumentList $arguments -WorkingDirectory (Join-Path $root 'launcher') -Wait -PassThru -WindowStyle Hidden
        if ($process.ExitCode -ne 0) { throw "$arguments failed with exit code $($process.ExitCode)" }
    }
    & .\launcher\VerifyArtwork.ps1
    & node 'embedded/verify-package.mjs'
    if ($LASTEXITCODE -ne 0) { throw 'Packaged app launch test failed' }
    & node 'embedded/verify-start-menu.mjs'
    if ($LASTEXITCODE -ne 0) { throw 'Start menu watcher test failed' }
    if (!$SkipBrowser) {
        $tests = @(
            'winter-road/preview-motion/verify-wing.mjs',
            'winter-road/preview-motion/proof.mjs',
            'embedded/verify-host.mjs',
            'embedded/verify-hover-motion.mjs',
            'embedded/verify-idle.mjs',
            'embedded/verify-preview.mjs',
            'embedded/verify-routes.mjs',
            'embedded/verify-dot-fade.mjs',
            'embedded/verify-settings-glass.mjs',
            'embedded/verify-workspace-glass.mjs',
            'embedded/verify-file-glass.mjs',
            'source/theme/verify.mjs'
        )
        foreach ($test in $tests) {
            Write-Host "Testing $test"
            & node $test
            if ($LASTEXITCODE -ne 0) { throw "$test failed" }
        }
    }
} finally {
    Pop-Location
}
