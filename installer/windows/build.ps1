# Builds Output\Margin_<version>_x64-setup.exe with SetupBuilder.
#   .\build.ps1 -Msi ..\Margin_0.6.0_x64_en-US.msi     take margin.exe from the official MSI
#   .\build.ps1 -Exe path\to\margin.exe                or use a margin.exe you built
#   .\build.ps1                                        build again with the same margin.exe
param([string]$Msi, [string]$Exe, [string]$SetupBuilder = "$env:LOCALAPPDATA\Programs\SetupBuilder\SetupBuilderCmd.exe")
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$bin = Join-Path $root 'bin\margin.exe'
if (-not (Test-Path $SetupBuilder)) { throw 'SetupBuilderCmd.exe not found; install SetupBuilder 2.8.0 or newer, or pass -SetupBuilder <path>.' }

$unpack = $null
if ($Msi) {
    # An "administrative install" only unpacks the files; nothing is installed.
    $unpack = Join-Path ([IO.Path]::GetTempPath()) ("margin-msi-" + [guid]::NewGuid().ToString('N'))
    $p = Start-Process msiexec -ArgumentList '/a', "`"$((Resolve-Path $Msi).Path)`"", '/qn', "TARGETDIR=`"$unpack`"" -Wait -PassThru
    if ($p.ExitCode) { throw "Unpacking the MSI failed ($($p.ExitCode))" }
    $Exe = (Get-ChildItem $unpack -Recurse -Filter margin.exe | Select-Object -First 1).FullName
}
if ($Exe) {
    New-Item -ItemType Directory -Force (Split-Path $bin) | Out-Null
    # Not Copy-Item: it fails when -Exe is bin\margin.exe itself.
    [IO.File]::WriteAllBytes($bin, [IO.File]::ReadAllBytes((Resolve-Path $Exe).Path))
}
if ($unpack) { Remove-Item $unpack -Recurse -Force }

# The license and the icon come from Margin's repository, so they are never out of date.
Copy-Item (Join-Path $root '..\..\LICENSE') (Join-Path $root 'assets\LICENSE.txt') -Force
Copy-Item (Join-Path $root '..\..\src-tauri\icons\icon.ico') (Join-Path $root 'assets\margin.ico') -Force
if (-not (Test-Path $bin)) { throw 'No bin\margin.exe yet: pass -Msi or -Exe.' }

# The setup's version is the app's version.
$version = (Get-Item $bin).VersionInfo.ProductVersion
if ($version -notmatch '^\d+\.\d+\.\d+') { throw "margin.exe has no usable version ('$version')." }
$project = Join-Path $root 'Margin.setup'
$setup = [IO.File]::ReadAllText($project)
[IO.File]::WriteAllText($project, [regex]::Replace($setup, '(?m)^AppVersion=[^\r\n]*', "AppVersion=$version"))

$out = Join-Path $root "Output\Margin_${version}_x64-setup.exe"
& $SetupBuilder $project "/O$out"
if ($LASTEXITCODE) { throw "SetupBuilder failed ($LASTEXITCODE)" }
