<#
.SYNOPSIS
    Builds CloudStream Desktop as a true single-file standalone Windows executable
    (frontend + compressed JRE + cs3-runtime-all.jar + libmpv-2.dll embedded inside the binary).
#>
[CmdletBinding()]
param(
    [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$Cs3Dir = Join-Path $RootDir "cs3-runtime"
$SourceJar = Join-Path $Cs3Dir "build\libs\cs3-runtime-all.jar"
$StageDir = Join-Path $RootDir "target\runtime-stage"
$StageJreDir = Join-Path $StageDir "jre"
$StageJar = Join-Path $StageDir "cs3-runtime-all.jar"
$NativeDepsDir = Join-Path $RootDir "target\native-deps"
$LibMpvPath = Join-Path $NativeDepsDir "libmpv-2.dll"
$StageLibMpv = Join-Path $StageDir "libmpv-2.dll"
$ResourcesDir = Join-Path $RootDir "src-tauri\resources"
$EmbeddedZip = Join-Path $RootDir "src-tauri\embedded-runtime.zip"
$PortableRoot = Join-Path $RootDir "dist-portable"
$LegacyPortableDir = Join-Path $PortableRoot "CloudStreamDesktop"
$PortableExe = Join-Path $PortableRoot "CloudStreamDesktop.exe"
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

function Stop-LockingReleaseProcess {
    param([string]$BinaryPath)

    if (-not (Test-Path $BinaryPath -PathType Leaf)) {
        return
    }

    $resolved = (Resolve-Path $BinaryPath).Path
    $isLocked = $false
    try {
        $stream = [System.IO.File]::Open($resolved, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
        $stream.Dispose()
    } catch {
        $isLocked = $true
    }

    if (-not $isLocked) {
        return
    }

    $lockingProcs = Get-Process -Name "cloudstream-desktop" -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and ($_.Path -ieq $resolved) }

    if ($lockingProcs) {
        Write-Warning "Stopping locked process using $resolved..."
        $lockingProcs | Stop-Process -Force
        Start-Sleep -Milliseconds 500
    } else {
        Write-Warning "$resolved appears locked by another process; build may fail if Cargo cannot overwrite it."
    }
}

function Ensure-LibMpv {
    param(
        [string]$DepsDir,
        [string]$TargetDllPath
    )

    $minBytes = 10MB
    if ((Test-Path -Path $TargetDllPath -PathType Leaf) -and ((Get-Item $TargetDllPath).Length -gt $minBytes)) {
        $existingSize = (Get-Item $TargetDllPath).Length
        Write-Host "Using cached libmpv-2.dll ($existingSize bytes): $TargetDllPath"
        return
    }

    New-Item -ItemType Directory -Force -Path $DepsDir | Out-Null
    $archivePath = Join-Path $DepsDir "mpv-dev.7z"
    $extractDir = Join-Path $DepsDir "_extract-mpv-tmp"

    $headers = @{ "User-Agent" = "cloudstream-desktop-build" }
    $apiUrl = "https://api.github.com/repos/zhongfly/mpv-winbuild/releases/latest"
    Write-Host "Querying latest mpv-winbuild release for libmpv-2.dll..."
    $release = Invoke-RestMethod -Uri $apiUrl -Headers $headers
    $asset = $release.assets |
        Where-Object {
            $_.name -like "mpv-dev-x86_64-*.7z" -and
            $_.name -notmatch "(?i)(v3|lgpl)"
        } |
        Select-Object -First 1

    if (-not $asset -or -not $asset.browser_download_url) {
        throw "Could not find a matching mpv-dev-x86_64-*.7z asset (excluding v3/lgpl) in $apiUrl."
    }

    Write-Host "Downloading $($asset.name) ($($asset.size) bytes) to $archivePath..."
    $prevProgress = $ProgressPreference
    $ProgressPreference = "SilentlyContinue"
    try {
        Invoke-WebRequest -Uri $asset.browser_download_url -Headers $headers -OutFile $archivePath -UseBasicParsing
    } finally {
        $ProgressPreference = $prevProgress
    }

    if (-not (Test-Path -Path $archivePath -PathType Leaf)) {
        throw "Downloaded archive not found at $archivePath."
    }

    if (Test-Path -Path $extractDir) {
        Remove-Item -Recurse -Force $extractDir
    }
    New-Item -ItemType Directory -Force -Path $extractDir | Out-Null

    try {
        $tarCmd = Get-Command "tar.exe" -ErrorAction SilentlyContinue
        if (-not $tarCmd) {
            throw "Windows tar.exe not found on PATH; cannot extract $archivePath."
        }

        Write-Host "Extracting libmpv-2.dll from $archivePath using tar.exe..."
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            & $tarCmd.Source -xf $archivePath -C $extractDir "*libmpv-2.dll" 2>$null
            $foundDll = Get-ChildItem -Path $extractDir -Recurse -File -Filter "libmpv-2.dll" -ErrorAction SilentlyContinue |
                Select-Object -First 1

            if (-not $foundDll) {
                & $tarCmd.Source -xf $archivePath -C $extractDir
                if ($LASTEXITCODE -ne 0) {
                    throw "tar.exe failed extracting $archivePath with exit code $LASTEXITCODE."
                }
                $foundDll = Get-ChildItem -Path $extractDir -Recurse -File -Filter "libmpv-2.dll" -ErrorAction SilentlyContinue |
                    Select-Object -First 1
            }
        } finally {
            $ErrorActionPreference = $prevPref
        }

        if (-not $foundDll) {
            throw "libmpv-2.dll was not found inside $archivePath."
        }

        Copy-Item -Force $foundDll.FullName $TargetDllPath
    } finally {
        if (Test-Path -Path $extractDir) {
            Remove-Item -Recurse -Force $extractDir
        }
    }

    if (-not (Test-Path -Path $TargetDllPath -PathType Leaf)) {
        throw "Expected libmpv-2.dll at $TargetDllPath after extraction."
    }
    $dllSize = (Get-Item $TargetDllPath).Length
    if ($dllSize -le $minBytes) {
        Remove-Item -Force $TargetDllPath -ErrorAction SilentlyContinue
        throw "Extracted libmpv-2.dll at $TargetDllPath is too small ($dllSize bytes; expected > $minBytes bytes)."
    }
    Write-Host "Prepared libmpv-2.dll ($dllSize bytes): $TargetDllPath"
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

Write-Host "==> [2/6] Staging minimized JRE, cs3-runtime-all.jar, and libmpv-2.dll in target\runtime-stage\..." -ForegroundColor Cyan
$JlinkBin = Find-Jlink
Write-Host "Using jlink: $JlinkBin"

if (Test-Path $StageDir) {
    Remove-Item -Recurse -Force $StageDir
}
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

$JlinkModules = @(
    "java.base",
    "java.logging",
    "java.xml",
    "java.naming",
    "java.net.http",
    "java.sql",
    "java.desktop",
    "java.instrument",
    "jdk.crypto.ec",
    "jdk.dynalink",
    "jdk.unsupported",
    "jdk.zipfs"
) -join ","

& $JlinkBin `
    --add-modules $JlinkModules `
    --strip-debug `
    --no-man-pages `
    --no-header-files `
    --compress=zip-6 `
    --output $StageJreDir
if ($LASTEXITCODE -ne 0) {
    throw "jlink failed with exit code $LASTEXITCODE"
}

$StageJavaExe = Join-Path $StageJreDir "bin\java.exe"
$ListedModules = & $StageJavaExe --list-modules
if ($LASTEXITCODE -ne 0) {
    throw "Failed to list modules from staged JRE at $StageJreDir (exit code $LASTEXITCODE)"
}
if (-not ($ListedModules | Where-Object { $_ -match '^jdk\.zipfs(@|$)' })) {
    throw "Staged JRE at $StageJreDir is missing required module 'jdk.zipfs'. Listed modules: $($ListedModules -join ', ')"
}

Copy-Item -Force $SourceJar $StageJar

Ensure-LibMpv -DepsDir $NativeDepsDir -TargetDllPath $LibMpvPath
Copy-Item -Force $LibMpvPath $StageLibMpv

Write-Host "==> [3/6] Creating src-tauri\embedded-runtime.zip and cleaning stale loose resources..." -ForegroundColor Cyan
$StaleJreDir = Join-Path $ResourcesDir "jre"
$StaleJar = Join-Path $ResourcesDir "cs3-runtime-all.jar"
$StaleLibMpv = Join-Path $ResourcesDir "libmpv-2.dll"
if (Test-Path $StaleJreDir) {
    Remove-Item -Recurse -Force $StaleJreDir
}
if (Test-Path $StaleJar) {
    Remove-Item -Force $StaleJar
}
if (Test-Path $StaleLibMpv) {
    Remove-Item -Force $StaleLibMpv
}

if (Test-Path $EmbeddedZip) {
    Remove-Item -Force $EmbeddedZip
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $StageDir,
    $EmbeddedZip,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
)

if (-not (Test-Path $EmbeddedZip -PathType Leaf)) {
    throw "Expected embedded runtime archive at $EmbeddedZip was not created."
}

Write-Host "==> [4/6] Building frontend (npm run build)..." -ForegroundColor Cyan
Push-Location $RootDir
try {
    & npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "npm run build failed with exit code $LASTEXITCODE"
    }

    Write-Host "==> [5/6] Building standalone Tauri binary (--features custom-protocol,embed-runtime)..." -ForegroundColor Cyan
    Stop-LockingReleaseProcess -BinaryPath $ReleaseExe

    $installerOk = $false
    if (-not $SkipInstaller) {
        Write-Host "Running Tauri bundle build (NSIS / MSI)..."
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            & npx --yes @tauri-apps/cli@2 build --features "custom-protocol,embed-runtime" --ignore-version-mismatches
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
        Write-Host "Running fallback: cargo build --release -p cloudstream-desktop --features `"custom-protocol,embed-runtime`"..." -ForegroundColor Yellow
        & cargo build --release -p cloudstream-desktop --features "custom-protocol,embed-runtime"
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build --release -p cloudstream-desktop --features custom-protocol,embed-runtime failed with exit code $LASTEXITCODE"
        }
    }
} finally {
    Pop-Location
}

if (-not (Test-Path $ReleaseExe -PathType Leaf)) {
    throw "Release binary not found at $ReleaseExe"
}

Write-Host "==> [6/6] Packaging single-file portable executable dist-portable\CloudStreamDesktop.exe..." -ForegroundColor Cyan
if (Test-Path $LegacyPortableDir) {
    Remove-Item -Recurse -Force $LegacyPortableDir
}
if (Test-Path $PortableExe) {
    Remove-Item -Force $PortableExe
}
New-Item -ItemType Directory -Force -Path $PortableRoot | Out-Null
Copy-Item -Force $ReleaseExe $PortableExe

Write-Host ""
Write-Host "=== Single-File Release Build Complete ===" -ForegroundColor Green
Write-Host "Embedded ZIP    : $EmbeddedZip ($((Get-Item $EmbeddedZip).Length) bytes)"
Write-Host "Portable EXE    : $PortableExe ($((Get-Item $PortableExe).Length) bytes)"

$BundleDir = Join-Path $RootDir "target\release\bundle"
if (Test-Path $BundleDir) {
    $installers = Get-ChildItem -Path $BundleDir -Recurse -File -Include *.exe,*.msi -ErrorAction SilentlyContinue
    foreach ($inst in $installers) {
        Write-Host "Installer       : $($inst.FullName) ($($inst.Length) bytes)"
    }
}
