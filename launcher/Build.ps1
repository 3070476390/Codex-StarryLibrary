param([switch]$WithTests,[switch]$UseBaked)
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
Push-Location -LiteralPath $PSScriptRoot
try {
    $wpf = @("/r:$framework\WPF\WindowsBase.dll","/r:$framework\WPF\PresentationCore.dll",
             "/r:$framework\WPF\PresentationFramework.dll","/r:$framework\System.Xaml.dll")
    if (!$UseBaked) {
        & node '.\strokes\compile.mjs'
        if ($LASTEXITCODE -ne 0) { throw 'Stroke build failed' }
        & node '.\strokes\bake.mjs'
        if ($LASTEXITCODE -ne 0) { throw 'Atlas generation failed' }
        & "$framework\csc.exe" /nologo /codepage:65001 /target:exe /out:BakeType.exe @wpf BakeType.cs VectorLettering.cs
        if ($LASTEXITCODE -ne 0) { throw 'Type tool build failed' }
        & '.\BakeType.exe'
        if ($LASTEXITCODE -ne 0) { throw 'Type atlas generation failed' }
    }
    & "$framework\csc.exe" /nologo /target:exe /out:BakeShaders.exe BakeShaders.cs
    if ($LASTEXITCODE -ne 0) { throw 'Shader tool build failed' }
    & '.\BakeShaders.exe'
    if ($LASTEXITCODE -ne 0) { throw 'Shader build failed' }
    $master = '..\assets\StarryLibrary-3840x2160.png'
    Add-Type -AssemblyName System.Drawing
    $image = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $master).Path)
    try {
        if ($image.Width -ne 3840 -or $image.Height -ne 2160) { throw 'Expected the original 3840 x 2160 artwork.' }
    } finally { $image.Dispose() }
    $binary = '..\Codex-StarryLibrary.exe'
    $options = @(
        '/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/unsafe',
        '/win32icon:Stars.ico','/win32manifest:Launcher.manifest',
        "/resource:$master,Painting.png",'/resource:strokes\tracing.bin,Tracing.bin',
        '/resource:strokes\ink.deflate,Ink.bin','/resource:strokes\field.deflate,Field.bin',
        '/resource:type.deflate,Type.bin','/resource:Triangle.cso','/resource:Library.cso',
        "/out:$binary",
        "/r:$framework\WPF\UIAutomationClient.dll","/r:$framework\WPF\UIAutomationTypes.dll",
        "/r:$framework\System.Runtime.Serialization.dll",
        "/r:$framework\Microsoft.CSharp.dll","/r:$framework\System.Windows.Forms.dll","/r:$framework\System.Drawing.dll"
    ) + $wpf
    $code = @('Launcher.cs','Activation.cs','Placement.cs','LibraryArt.cs','VectorLettering.cs','StrokeReveal.cs',
              'GpuCanvas.cs','GpuSurface.cs','SceneFrame.cs','FrameClock.cs','WorkspaceReady.cs','StartupSignal.cs',
              'Embedded.cs','StartMenuLink.cs')
    & "$framework\csc.exe" @options @code
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
    if ($WithTests) {
        $testOptions = $options | Where-Object { $_ -notlike '/out:*' -and $_ -notlike '/target:*' -and $_ -notlike '/main:*' }
        & "$framework\csc.exe" @testOptions /target:exe /out:MotionTests.exe /main:MotionTests @code MotionTests.cs
        if ($LASTEXITCODE -ne 0) { throw 'Motion test build failed' }
        & "$framework\csc.exe" @testOptions /target:exe /out:ActivationTests.exe /main:ActivationTests @code ActivationTests.cs StartMenuTests.cs
        if ($LASTEXITCODE -ne 0) { throw 'Activation test build failed' }
        & "$framework\csc.exe" /nologo /target:exe /platform:x64 /codepage:65001 "/r:$framework\System.Runtime.Serialization.dll" /out:PlacementTests.exe Placement.cs PlacementTests.cs
        if ($LASTEXITCODE -ne 0) { throw 'Placement test build failed' }
    }
} finally {
    Pop-Location
}
