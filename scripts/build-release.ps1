<#
.SYNOPSIS
    Builds CloudStream Desktop standalone Windows release (bundled JRE + fatJar + Tauri installer + portable folder).
#>
[CmdletBinding()]
param(
    [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$Cs3Dir = Join-Path $RootDir "cs3-runtime"
$ResourcesDir = Join-Path $RootDir "src-tauri\resources"
$JreDir = Join-Path $ResourcesDir "jre"
$TargetJar = Join-Path $ResourcesDir "cs3-runtime-all.jar"
$SourceJar = Join-Path $Cs3Dir "build\libs\cs3-runtime-all.jar"
$PortableDir = Join-Path $RootDir "dist-portable\CloudStreamDesktop"
$ReleaseExe = Join-Path $RootDir "target\release\cloudstream-desktop.exe"

function Find-Jlink {
    $candidates = New-Object System.Collections.Generic.List[string]

    if ($env:JAVA_HOME) {
        $candidates.Add((Join-Path $env:JAVA_HOME.Trim() "bin\jlink.exe"))
    }

    $cmd = Get-Command "jlink.exe" -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) {
        $candidates.Add($cmd.Source)
    }

    foreach ($root in @(
        "C:\Program Files\Java",
        "C:\Program Files\Eclipse Adoptium",
        "C:\Program Files\Microsoft"
    )) {
        if (Test-Path $root) {
            Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue |
                Sort-Object Name -Descending |
                ForEach-Object {
                    $candidates.Add((Join-Path $_.FullName "bin\jlink.exe"))
                }
        }
    }

    $candidates.Add("C:\Program Files\Android\Android Studio\jbr\bin\jlink.exe")

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -Path $candidate -PathType Leaf)) {
            $jdkHome = Split-Path -Parent (Split-Path -Parent $candidate)
            if (Test-Path -Path (Join-Path $jdkHome "jmods") -PathType Container) {
                return (Resolve-Path $candidate).Path
            }
        }
    }

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -Path $candidate -PathType Leaf)) {
            return (Resolve-Path $candidate).Path
        }
    }

    throw "Could not locate jlink.exe. Install a JDK (17+) or set JAVA_HOME."
}

Write-Host "==> [1/6] Building cs3-runtime fatJar..." -ForegroundColor Cyan
Push-Location $Cs3Dir
try {
    & ".\gradlew.bat" fatJar
    if ($LASTEXITCODE -ne 0) {
        throw "gradlew.bat fatJar failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

if (-not (Test-Path $SourceJar -PathType Leaf)) {
    throw "Expected fatJar at $SourceJar was not produced."
}

Write-Host "==> [2/6] Locating jlink.exe..." -ForegroundColor Cyan
$JlinkBin = Find-Jlink
Write-Host "Using jlink: $JlinkBin"

Write-Host "==> [3/6] Generating minimized JRE in src-tauri\resources\jre..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $ResourcesDir | Out-Null
if (Test-Path $JreDir) {
    Remove-Item -Recurse -Force $JreDir
}

$JlinkModules = @(
    "java.base",
    "java.logging",
    "java.xml",
    "java.naming",
    "java.net.http",
    "java.sql",
    "java.desktop",
    "jdk.crypto.ec",
    "jdk.unsupported"
) -join ","

& $JlinkBin `
    --add-modules $JlinkModules `
    --strip-debug `
    --no-man-pages `
    --no-header-files `
    --compress=zip-6 `
    --output $JreDir
if ($LASTEXITCODE -ne 0) {
    throw "jlink failed with exit code $LASTEXITCODE"
}

Write-Host "==> [4/6] Staging cs3-runtime-all.jar into src-tauri\resources\..." -ForegroundColor Cyan
Copy-Item -Force $SourceJar $TargetJar

Write-Host "==> [5/6] Building frontend and Tauri release binary..." -ForegroundColor Cyan
Push-Location $RootDir
try {
    & npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "npm run build failed with exit code $LASTEXITCODE"
    }

    $installerOk = $false
    if (-not $SkipInstaller) {
        Write-Host "Running Tauri bundle build (NSIS / MSI)..."
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            & npx --yes @tauri-apps/cli@2 build --ignore-version-mismatches
            if ($LASTEXITCODE -eq 0) {
                $installerOk = $true
            } else {
                Write-Warning "Tauri bundler exited with code $LASTEXITCODE (NSIS/WiX may be unavailable offline). Falling back to cargo build --release."
            }
        } finally {
            $ErrorActionPreference = $prevPref
        }
    }

    if (-not $installerOk -or -not (Test-Path $ReleaseExe -PathType Leaf)) {
        Write-Host "Running fallback: cargo build --release -p cloudstream-desktop..." -ForegroundColor Yellow
        & cargo build --release -p cloudstream-desktop
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build --release -p cloudstream-desktop failed with exit code $LASTEXITCODE"
        }
    }
} finally {
    Pop-Location
}

if (-not (Test-Path $ReleaseExe -PathType Leaf)) {
    throw "Release binary not found at $ReleaseExe"
}

Write-Host "==> [6/6] Assembling portable release folder dist-portable\CloudStreamDesktop\..." -ForegroundColor Cyan
if (Test-Path $PortableDir) {
    Remove-Item -Recurse -Force $PortableDir
}
$PortableResDir = Join-Path $PortableDir "resources"
New-Item -ItemType Directory -Force -Path $PortableResDir | Out-Null

Copy-Item -Force $ReleaseExe (Join-Path $PortableDir "cloudstream-desktop.exe")
Copy-Item -Force $TargetJar (Join-Path $PortableResDir "cs3-runtime-all.jar")
Copy-Item -Recurse -Force $JreDir (Join-Path $PortableResDir "jre")

Write-Host ""
Write-Host "=== Release Build Complete ===" -ForegroundColor Green
Write-Host "Portable folder : $PortableDir"
Write-Host "Portable exe    : $(Join-Path $PortableDir 'cloudstream-desktop.exe') ($((Get-Item (Join-Path $PortableDir 'cloudstream-desktop.exe')).Length) bytes)"
Write-Host "Bundled JAR     : $(Join-Path $PortableResDir 'cs3-runtime-all.jar') ($((Get-Item (Join-Path $PortableResDir 'cs3-runtime-all.jar')).Length) bytes)"
Write-Host "Bundled JRE     : $(Join-Path $PortableResDir 'jre\bin\java.exe')"

$BundleDir = Join-Path $RootDir "target\release\bundle"
if (Test-Path $BundleDir) {
    $installers = Get-ChildItem -Path $BundleDir -Recurse -File -Include *.exe,*.msi -ErrorAction SilentlyContinue
    foreach ($inst in $installers) {
        Write-Host "Installer       : $($inst.FullName) ($($inst.Length) bytes)"
    }
}
