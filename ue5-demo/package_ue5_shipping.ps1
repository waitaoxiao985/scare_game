#Requires -Version 5.1
<#
.SYNOPSIS
    Xingfuli 404 (1999) - UE 5.9 Windows Shipping Packager, Zip Archiver & Manifest Generator.

.DESCRIPTION
    Packages d:\scare_game\ue5-demo\Xingfuli404Demo.uproject into a standalone Win64 Shipping build
    using prebuilt UnrealGame-Win64-Shipping.exe (pure Blueprint project, no Visual Studio required).
    Protects C: drive by redirecting Local DDC / Zen to E:\UE_DDC, TEMP/TMP to E:\UE_Builds\_Temp,
    and writing all staging, archive, zip, and manifest outputs to E:\UE_Builds\.

.EXAMPLE
    .\package_ue5_shipping.ps1 -Version "3.1.0"
    .\package_ue5_shipping.ps1 -Version "3.1.0" -StageOnly
    .\package_ue5_shipping.ps1 -Version "3.1.0" -ZipOnly
    .\package_ue5_shipping.ps1 -Version "3.1.0" -EngineDir "E:\UE\UE_5.9" -DdcDir "E:\UE_DDC"
#>
[CmdletBinding()]
param(
    [string]$Version = "3.2.0",
    [string]$EngineDir = "",
    [string]$DdcDir = "E:\UE_DDC",
    [string]$BuildRoot = "E:\UE_Builds",
    [string]$ArchiveDir = "",
    [string]$RepoBaseUrl = "https://github.com/waitaoxiao985/scare_game/releases/download/latest",
    [string]$MinLauncherVersion = "",
    [string]$Notes = "",
    [switch]$StageOnly,
    [switch]$ZipOnly,
    [switch]$KeepPdb,
    [switch]$NoZip,
    [switch]$AllowOversize
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
    # Ignore in non-interactive hosts
}

$ProjectDir   = Split-Path -Parent $MyInvocation.MyCommand.Path
$UProjectPath = Join-Path $ProjectDir "Xingfuli404Demo.uproject"
$ExeRelPath   = "Xingfuli404Demo.exe"
$RequiredMaps = @(
    "L_OpeningCinema",
    "L_MainMenu",
    "L_TapeDesk",
    "L_Loading",
    "L_1F_PTDemo",
    "L_6F_Prologue",
    "L_2F_BeanMill"
)
$RequiredMovies = @(
    "boot_rain_1999.mp4",
    "opening_cinema_1999.mp4"
)

# Default Chinese release notes encoded as UTF-8 Base64 so PS 5.1 never suffers CP936 mojibake without BOM:
# "UE 5.9 千禧梦核版：26s 实机入场电影 + 全楷体主菜单 + 暗室选带桌 + 6F 序章 & 1F 六室全机制 + [F2] 千禧 CCD 滤镜 + [C] 拍照"
$DefaultNotesUtf8Base64 = "VUUgNS45IOWNg+emp+aipuaguOeJiO+8mjI2cyDlrp7mnLrlhaXlnLrnlLXlvbEgKyDlhajmpbfkvZPkuLvoj5zljZUgKyDmmpflrqTpgInluKbmoYwgKyA2RiDluo/nq6AgJiAxRiDlha3lrqTlhajmnLrliLYgKyBbRjJdIOWNg+empyBDQ0Qg5ruk6ZWcICsgW0NdIOaLjeeFpw=="

function Write-Info {
    param([string]$Message)
    Write-Host "[UE5-Ship] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[OK]       $Message" -ForegroundColor Green
}

function Write-WarnMsg {
    param([string]$Message)
    Write-Host "[WARN]     $Message" -ForegroundColor Yellow
}

function Get-DriveFreeGB {
    param([string]$DriveLetter)
    try {
        $drv = Get-PSDrive -Name $DriveLetter -ErrorAction Stop
        return [math]::Round($drv.Free / 1GB, 2)
    } catch {
        return -1
    }
}

function Get-EngineVersionFromDir {
    param([string]$RootPath)
    $versionFile = Join-Path $RootPath "Engine\Build\Build.version"
    if (Test-Path -LiteralPath $versionFile) {
        try {
            $verJson = Get-Content -LiteralPath $versionFile -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($null -ne $verJson.MajorVersion -and $null -ne $verJson.MinorVersion) {
                return ("{0}.{1}" -f $verJson.MajorVersion, $verJson.MinorVersion)
            }
        } catch {
            # Fallback below
        }
    }
    if ($RootPath -match "UE[_ -]?(5\.\d+)") {
        return $Matches[1]
    }
    return "5.9"
}

function Test-ValidShippingEngineRoot {
    param([string]$Candidate)
    if ([string]::IsNullOrWhiteSpace($Candidate)) {
        return $false
    }
    $trimmed = $Candidate.Trim().TrimEnd('\', '/')
    if (-not (Test-Path -LiteralPath $trimmed)) {
        return $false
    }
    $runUat = Join-Path $trimmed "Engine\Build\BatchFiles\RunUAT.bat"
    $shipExe = Join-Path $trimmed "Engine\Binaries\Win64\UnrealGame-Win64-Shipping.exe"
    return (Test-Path -LiteralPath $runUat) -and (Test-Path -LiteralPath $shipExe)
}

function Resolve-UE5Engine {
    param([string]$PreferredDir)

    $candidates = New-Object System.Collections.Generic.List[string]
    if (-not [string]::IsNullOrWhiteSpace($PreferredDir)) {
        $candidates.Add($PreferredDir)
    }
    if (-not [string]::IsNullOrWhiteSpace($env:UE5_ROOT)) {
        $candidates.Add($env:UE5_ROOT)
    }
    if (-not [string]::IsNullOrWhiteSpace($env:UNREAL_ENGINE_ROOT)) {
        $candidates.Add($env:UNREAL_ENGINE_ROOT)
    }

    # Priority default verified installation
    $candidates.Add("E:\UE\UE_5.9")

    # Epic Games Launcher manifest
    $launcherManifest = "C:\ProgramData\Epic\UnrealEngineLauncher\LauncherInstalled.dat"
    if (Test-Path -LiteralPath $launcherManifest) {
        try {
            $manifestObj = Get-Content -LiteralPath $launcherManifest -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($null -ne $manifestObj -and $null -ne $manifestObj.InstallationList) {
                foreach ($item in $manifestObj.InstallationList) {
                    if ($null -ne $item.AppName -and $item.AppName -match "^UE_5\.\d+" -and -not [string]::IsNullOrWhiteSpace($item.InstallLocation)) {
                        $candidates.Add([string]$item.InstallLocation)
                    }
                }
            }
        } catch {
            # Ignore unreadable manifest
        }
    }

    # Common disk locations
    foreach ($drv in @("E:", "D:", "C:")) {
        foreach ($sub in @("UE", "Program Files\Epic Games", "Epic Games")) {
            $base = Join-Path "$drv\" $sub
            if (Test-Path -LiteralPath $base) {
                $dirs = @(Get-ChildItem -LiteralPath $base -Directory -Filter "UE*5*" -ErrorAction SilentlyContinue)
                foreach ($d in $dirs) {
                    $candidates.Add($d.FullName)
                }
            }
        }
    }

    $seen = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($cand in $candidates) {
        if ([string]::IsNullOrWhiteSpace($cand)) { continue }
        $norm = $cand.Trim().TrimEnd('\', '/')
        if (-not $seen.Add($norm)) { continue }
        if (Test-ValidShippingEngineRoot -Candidate $norm) {
            return [PSCustomObject]@{
                Root    = $norm
                Version = (Get-EngineVersionFromDir -RootPath $norm)
                RunUAT  = (Join-Path $norm "Engine\Build\BatchFiles\RunUAT.bat")
            }
        }
    }

    throw "Could not locate a valid UE 5.x installation with RunUAT.bat and UnrealGame-Win64-Shipping.exe. Pass -EngineDir explicitly."
}

function Get-DirectorySizeBytes {
    param([string]$DirPath)
    if (-not (Test-Path -LiteralPath $DirPath)) {
        return [int64]0
    }
    $sum = [int64]0
    foreach ($f in (Get-ChildItem -LiteralPath $DirPath -Recurse -File -Force -ErrorAction SilentlyContinue)) {
        $sum += $f.Length
    }
    return $sum
}

function Normalize-ZenProjectStoreLoopback {
    param([string]$ProjectStorePath)
    if (-not (Test-Path -LiteralPath $ProjectStorePath)) {
        return
    }
    try {
        $raw = Get-Content -LiteralPath $ProjectStorePath -Raw -Encoding UTF8
        $obj = $raw | ConvertFrom-Json
        if ($null -ne $obj.zenserver -and $obj.zenserver.islocalhost -eq $true -and $obj.zenserver.hostname -eq "[::1]") {
            # On Windows hosts with local WinInet proxies (e.g. Clash/v2ray), .NET HttpClient bypasses
            # 127.0.0.1/localhost via ProxyOverride but sends [::1] through the proxy and times out.
            # ZenServer listens dual-stack on 0.0.0.0:8558 and [::]:8558, so 127.0.0.1 is 100% local & proxy-safe.
            $patched = $raw -replace '"hostname"\s*:\s*"\[::1\]"', '"hostname": "127.0.0.1"'
            $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
            [System.IO.File]::WriteAllText($ProjectStorePath, $patched, $utf8NoBom)
            Write-Ok "Normalized local ZenStore hostname [::1] -> 127.0.0.1 in $ProjectStorePath (Windows proxy-safe)"
        }
    } catch {
        Write-WarnMsg "Could not normalize Zen projectstore ($ProjectStorePath): $($_.Exception.Message)"
    }
}

function Invoke-RunUatPhase {
    param(
        [string]$RunUatPath,
        [string[]]$UatArgs,
        [string]$LogFile,
        [string]$PhaseLabel
    )
    Write-Info "Running RunUAT [$PhaseLabel]..."
    Write-Info "Log file: $LogFile"
    $sw = [System.Diagnostics.Stopwatch]::StartNew()

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $RunUatPath @UatArgs 2>&1 | Tee-Object -FilePath $LogFile
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }

    $sw.Stop()
    Write-Info ("RunUAT [{0}] finished in {1:N1}s with exit code {2}" -f $PhaseLabel, $sw.Elapsed.TotalSeconds, $exitCode)
    if ($exitCode -ne 0) {
        throw "RunUAT [$PhaseLabel] failed with exit code $exitCode. Inspect log: $LogFile"
    }
}

if (-not (Test-Path -LiteralPath $UProjectPath)) {
    throw "Project file not found: $UProjectPath"
}

$Version = $Version.Trim().TrimStart('v', 'V')
if ($Version -notmatch "^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$") {
    throw "Invalid -Version '$Version'. Expected semver format such as 3.1.0."
}

if ([string]::IsNullOrWhiteSpace($ArchiveDir)) {
    $ArchiveDir = Join-Path $BuildRoot "Xingfuli404_UE5"
}
if ([string]::IsNullOrWhiteSpace($MinLauncherVersion)) {
    $MinLauncherVersion = $Version
}
if ([string]::IsNullOrWhiteSpace($Notes)) {
    $Notes = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($DefaultNotesUtf8Base64))
}

$StagingDir       = Join-Path $BuildRoot "_Staging"
$LogsDir          = Join-Path $BuildRoot "_Logs"
$TempDir          = Join-Path $BuildRoot "_Temp"
$WindowsDir       = Join-Path $ArchiveDir "Windows"
$ProjectStorePath = Join-Path $ProjectDir "Saved\Cooked\Windows\ue.projectstore"
$AssetName        = "Xingfuli404-UE5-Win64-$Version.zip"
$ZipPath          = Join-Path $BuildRoot $AssetName
$ManifestPath     = Join-Path $BuildRoot "ue5-runtime.json"

# Ensure build, temp & DDC directories exist on E:
foreach ($dir in @($DdcDir, $BuildRoot, $ArchiveDir, $StagingDir, $LogsDir, $TempDir)) {
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
}

# CRITICAL: C: drive protection — force Local DDC, Zen data, and shader compile temp dirs to E:
[System.Environment]::SetEnvironmentVariable("UE-LocalDataCachePath", $DdcDir, "Process")
[System.Environment]::SetEnvironmentVariable("TEMP", $TempDir, "Process")
[System.Environment]::SetEnvironmentVariable("TMP", $TempDir, "Process")
Write-Ok "UE-LocalDataCachePath -> $DdcDir | TEMP/TMP -> $TempDir"

$cFreeBefore = Get-DriveFreeGB -DriveLetter "C"
$eFreeBefore = Get-DriveFreeGB -DriveLetter "E"
Write-Info "Disk space before build: C: $cFreeBefore GB free | E: $eFreeBefore GB free"
if ($cFreeBefore -ge 0 -and $cFreeBefore -lt 5) {
    throw "C: drive free space ($cFreeBefore GB) is critically low (< 5 GB). Aborting."
}

$EngineInfo = Resolve-UE5Engine -PreferredDir $EngineDir
Write-Ok "Detected UE $($EngineInfo.Version) at $($EngineInfo.Root)"

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"

try {
    if (-not $ZipOnly) {
        # Preflight: ensure all 7 official maps and both NonUFS movie files exist before invoking UAT
        foreach ($mapName in $RequiredMaps) {
            $mapFile = Join-Path $ProjectDir ("Content\Maps\{0}.umap" -f $mapName)
            if (-not (Test-Path -LiteralPath $mapFile)) {
                throw "Required map missing before Cook/Stage: $mapFile"
            }
        }
        foreach ($movieName in $RequiredMovies) {
            $movieFile = Join-Path $ProjectDir ("Content\Movies\{0}" -f $movieName)
            if (-not (Test-Path -LiteralPath $movieFile)) {
                throw "Required movie missing before Cook/Stage: $movieFile"
            }
        }
        Write-Ok ("Verified {0} required maps and {1} NonUFS movie(s) under Content/" -f $RequiredMaps.Count, $RequiredMovies.Count)

        $mapCookList = ($RequiredMaps -join "+")

        if (-not $StageOnly) {
            $cookLogFile = Join-Path $LogsDir "BuildCookRun_Cook_${Version}_${timestamp}.log"
            # CRITICAL: Never pass -allmaps! Third-party packs (PalmetroCity/Maps, HorrorMechanics/Demo)
            # contain unused showcase .umaps totaling >2.9 GiB that would exceed GitHub's 2 GB Release cap.
            $cookArgs = @(
                "BuildCookRun",
                "-project=$UProjectPath",
                "-noP4",
                "-platform=Win64",
                "-clientconfig=Shipping",
                "-cook",
                "-iostore",
                "-map=$mapCookList",
                "-SkipBuild",
                "-nocompileeditor",
                "-unattended",
                "-notraceserver",
                "-utf8output",
                "-NullRHI",
                "-LocalDataCachePath=$DdcDir"
            )
            Invoke-RunUatPhase -RunUatPath $EngineInfo.RunUAT -UatArgs $cookArgs -LogFile $cookLogFile -PhaseLabel "Cook"
        } else {
            Write-Info "Skipping Cook phase (-StageOnly); reusing cooked content in Saved\Cooked\Windows"
        }

        # Ensure UAT .NET HttpClient reaches local ZenServer even when a Windows system proxy is active
        Normalize-ZenProjectStoreLoopback -ProjectStorePath $ProjectStorePath

        if (Test-Path -LiteralPath $WindowsDir) {
            Write-Info "Cleaning previous archived output: $WindowsDir"
            Remove-Item -LiteralPath $WindowsDir -Recurse -Force
        }

        $stageLogFile = Join-Path $LogsDir "BuildCookRun_StagePak_${Version}_${timestamp}.log"
        $stageArgs = @(
            "BuildCookRun",
            "-project=$UProjectPath",
            "-noP4",
            "-platform=Win64",
            "-clientconfig=Shipping",
            "-skipcook",
            "-stage",
            "-pak",
            "-iostore",
            "-compressed",
            "-archive",
            "-archivedirectory=$ArchiveDir",
            "-stagingdirectory=$StagingDir",
            "-nodebuginfo",
            "-SkipBuild",
            "-nocompileeditor",
            "-unattended",
            "-notraceserver",
            "-utf8output",
            "-NullRHI",
            "-LocalDataCachePath=$DdcDir"
        )
        Invoke-RunUatPhase -RunUatPath $EngineInfo.RunUAT -UatArgs $stageArgs -LogFile $stageLogFile -PhaseLabel "Stage+Pak+Archive"
    } else {
        Write-Info "Skipping UAT (-ZipOnly); using existing archive at $WindowsDir"
    }
} finally {
    # Clean ephemeral shader/UAT temp files on E:
    if (Test-Path -LiteralPath $TempDir) {
        Get-ChildItem -LiteralPath $TempDir -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path -LiteralPath $WindowsDir)) {
    throw "Expected packaged output directory not found: $WindowsDir"
}

# Trim debug symbol files (.pdb) to keep Shipping download lean
if (-not $KeepPdb) {
    $pdbFiles = @(Get-ChildItem -LiteralPath $WindowsDir -Recurse -Filter "*.pdb" -File -ErrorAction SilentlyContinue)
    if ($pdbFiles.Count -gt 0) {
        $pdbBytes = [int64]0
        foreach ($pdb in $pdbFiles) {
            $pdbBytes += $pdb.Length
            Remove-Item -LiteralPath $pdb.FullName -Force
        }
        Write-Ok ("Trimmed {0} .pdb debug file(s), saved {1:N2} MiB" -f $pdbFiles.Count, ($pdbBytes / 1MB))
    } else {
        Write-Info "No .pdb files found in $WindowsDir (already clean)"
    }
}

# Verify packaged executable and NonUFS movies exist at expected relative paths
$packagedExe = Join-Path $WindowsDir $ExeRelPath
if (-not (Test-Path -LiteralPath $packagedExe)) {
    throw "Expected Shipping executable not found at $packagedExe"
}
$exeInfo = Get-Item -LiteralPath $packagedExe
Write-Ok ("Verified packaged executable: {0} ({1:N0} bytes)" -f $packagedExe, $exeInfo.Length)

$stagedMoviesDir = Join-Path $WindowsDir "Xingfuli404Demo\Content\Movies"
foreach ($movieName in $RequiredMovies) {
    $stagedMovie = Join-Path $stagedMoviesDir $movieName
    if (-not (Test-Path -LiteralPath $stagedMovie)) {
        throw "Expected NonUFS movie missing from staged build: $stagedMovie"
    }
}
Write-Ok ("Verified staged NonUFS movies in {0}" -f $stagedMoviesDir)

# Verify UE5 IoStore + ZenLoader container artifacts (.ucas / .utoc) are staged
$stagedPaksDir = Join-Path $WindowsDir "Xingfuli404Demo\Content\Paks"
$requiredIoStoreFiles = @(
    "global.ucas",
    "global.utoc",
    "Xingfuli404Demo-Windows.ucas",
    "Xingfuli404Demo-Windows.utoc"
)
foreach ($ioFile in $requiredIoStoreFiles) {
    $ioPath = Join-Path $stagedPaksDir $ioFile
    if (-not (Test-Path -LiteralPath $ioPath)) {
        throw "Expected IoStore/ZenLoader container missing from staged build: $ioPath (check -iostore / bUseIoStore=True)"
    }
}
$ucasBytes = (Get-Item -LiteralPath (Join-Path $stagedPaksDir "Xingfuli404Demo-Windows.ucas")).Length
$pakPath = Join-Path $stagedPaksDir "Xingfuli404Demo-Windows.pak"
$pakBytes = if (Test-Path -LiteralPath $pakPath) { (Get-Item -LiteralPath $pakPath).Length } else { [int64]0 }
Write-Ok ("Verified IoStore + Oodle containers: .ucas={0:N2} MiB, .pak={1:N2} MiB" -f ($ucasBytes / 1MB), ($pakBytes / 1MB))

$windowsSizeBytes = Get-DirectorySizeBytes -DirPath $WindowsDir
Write-Ok ("Packaged Windows/ directory size: {0:N2} MiB ({1:N0} bytes)" -f ($windowsSizeBytes / 1MB), $windowsSizeBytes)

if ($NoZip) {
    Write-Info "-NoZip specified; skipping zip creation and manifest generation."
    exit 0
}

# Create clean root-level zip (Xingfuli404Demo.exe at zip root)
if (Test-Path -LiteralPath $ZipPath) {
    Remove-Item -LiteralPath $ZipPath -Force
}

$topEntries = @(Get-ChildItem -LiteralPath $WindowsDir -Force | Select-Object -ExpandProperty Name)
if ($topEntries.Count -eq 0) {
    throw "Packaged directory is empty: $WindowsDir"
}

$tarCmd = Get-Command "tar.exe" -ErrorAction SilentlyContinue
$zipStopwatch = [System.Diagnostics.Stopwatch]::StartNew()
if ($null -ne $tarCmd) {
    Write-Info "Creating zip archive via tar.exe: $ZipPath"
    & $tarCmd.Source -a -cf $ZipPath -C $WindowsDir @topEntries
    if ($LASTEXITCODE -ne 0) {
        throw "tar.exe failed to create zip archive (exit code $LASTEXITCODE)."
    }
} else {
    Write-Info "tar.exe not found; creating zip archive via .NET ZipFile: $ZipPath"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $WindowsDir,
        $ZipPath,
        [System.IO.Compression.CompressionLevel]::Optimal,
        $false
    )
}
$zipStopwatch.Stop()

if (-not (Test-Path -LiteralPath $ZipPath)) {
    throw "Zip archive was not created: $ZipPath"
}

# Verify exeRelPath sits directly at zip root
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipArchive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
try {
    $rootExeEntry = $zipArchive.GetEntry($ExeRelPath)
    if ($null -eq $rootExeEntry) {
        throw "Zip verification failed: '$ExeRelPath' not found at zip root of $ZipPath"
    }
    $entryCount = $zipArchive.Entries.Count
} finally {
    $zipArchive.Dispose()
}

$zipFileInfo = Get-Item -LiteralPath $ZipPath
$zipSizeBytes = [int64]$zipFileInfo.Length
$zipSizeMiB = $zipSizeBytes / 1MB
Write-Ok ("Created zip in {0:N1}s: {1} ({2:N2} MiB, {3:N0} bytes, {4} entries)" -f $zipStopwatch.Elapsed.TotalSeconds, $ZipPath, $zipSizeMiB, $zipSizeBytes, $entryCount)

$maxGithubBytes = [int64]2000 * 1024 * 1024
if ($zipSizeBytes -ge $maxGithubBytes) {
    $oversizeMsg = ("Zip size ({0:N2} MiB) exceeds GitHub Release 2000 MiB safety threshold!" -f $zipSizeMiB)
    if ($AllowOversize) {
        Write-WarnMsg "$oversizeMsg (-AllowOversize specified; continuing)"
    } else {
        throw "$oversizeMsg Check cooked maps/DirectoriesToNeverCook or pass -AllowOversize only for local diagnostics."
    }
}

# Compute exact lowercase SHA-256
Write-Info "Computing SHA-256 of $ZipPath..."
$sha256Lower = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Ok "SHA-256: $sha256Lower"

# Write ue5-runtime.json following shared Electron desktop bridge contract
$trimmedBaseUrl = $RepoBaseUrl.Trim().TrimEnd('/')
$publishedAt = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")

$manifestObj = [ordered]@{
    schemaVersion      = 1
    version            = $Version
    engineVersion      = $EngineInfo.Version
    assetName          = $AssetName
    url                = "$trimmedBaseUrl/$AssetName"
    size               = $zipSizeBytes
    sha256             = $sha256Lower
    exeRelPath         = $ExeRelPath
    minLauncherVersion = $MinLauncherVersion
    publishedAt        = $publishedAt
    notes              = $Notes
}

$manifestJson = ($manifestObj | ConvertTo-Json -Depth 4) + "`n"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($ManifestPath, $manifestJson, $utf8NoBom)
Write-Ok "Wrote manifest: $ManifestPath"

$cFreeAfter = Get-DriveFreeGB -DriveLetter "C"
$eFreeAfter = Get-DriveFreeGB -DriveLetter "E"
Write-Info "Disk space after build: C: $cFreeAfter GB free | E: $eFreeAfter GB free"
Write-Ok "UE 5.9 Shipping packaging pipeline complete!"
