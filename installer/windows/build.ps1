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
    $bytes = [IO.File]::ReadAllBytes((Resolve-Path $Exe).Path)
    # Tauri writes the installer type into the exe, and Margin's updater downloads
    # that type. "NSS" means the setup .exe (per user, no administrator prompt)
    # instead of the MSI, so this is the same margin.exe as in the official setup.exe.
    $text = [Text.Encoding]::GetEncoding(28591).GetString($bytes)
    $mark = '__TAURI_BUNDLE_TYPE_VAR_'
    $at = $text.IndexOf($mark, [StringComparison]::Ordinal)
    if ($at -lt 0 -or $text.IndexOf($mark, $at + 1, [StringComparison]::Ordinal) -ge 0) { throw 'Expected exactly one Tauri bundle type in margin.exe.' }
    $now = $text.Substring($at + $mark.Length, 3)
    if ($now -notin 'MSI', 'NSS', 'UNK') { throw "Unknown Tauri bundle type '$now'." }
    [Text.Encoding]::ASCII.GetBytes('NSS').CopyTo($bytes, $at + $mark.Length)
    [IO.File]::WriteAllBytes($bin, $bytes)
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
