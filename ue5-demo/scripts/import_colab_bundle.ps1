#Requires -Version 5.1
<#
.SYNOPSIS
    Xingfuli 404 (1999) - Google Colab Asset Drop Bundle Importer & Validator for UE 5.9.

.DESCRIPTION
    Unpacks and strictly validates a Colab asset bundle (.zip or unpacked folder) containing
    colab_drop_manifest.json, UE5-scaled FBX meshes, and DirectX (-Y) PBR PNG textures into:
        d:\scare_game\ue5-demo\RawAssets\ColabDrops\<pack_name>\

    Optionally triggers fast CPU-only incremental UE 5.9 assembly via:
        .\run_build_demo.ps1 -Mode incremental
    (which runs with -NullRHI and NO GPU capture, keeping laptop GPU idle).

.EXAMPLE
    .\scripts\import_colab_bundle.ps1 -ZipPath "C:\Users\小外套\Downloads\1999_hero_props_v1.zip"

.EXAMPLE
    .\scripts\import_colab_bundle.ps1 -ZipPath "C:\Users\小外套\Downloads\1999_hero_props_v1.zip" -Force -SyncUE5

.EXAMPLE
    .\scripts\import_colab_bundle.ps1 -DriveSyncDir "G:\My Drive\Xingfuli404_ColabDrops" -SyncUE5
#>
[CmdletBinding()]
param(
    [string]$ZipPath = "",
    [string]$DriveSyncDir = "",
    [string]$TargetRoot = "",
    [string]$PackNameOverride = "",
    [string]$EngineDir = "",
    [switch]$Force,
    [switch]$SyncUE5
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
    # Ignore console encoding errors in non-interactive hosts
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
if ([string]::IsNullOrWhiteSpace($TargetRoot)) {
    $TargetRoot = Join-Path $ProjectDir "RawAssets\ColabDrops"
}
$RunBuildScript = Join-Path $ProjectDir "run_build_demo.ps1"

$ExpectedScaleConvention = "ue5_cm_minus_y_forward_z_up"
$ExpectedNormalConvention = "directx_minus_y"

function Write-Info {
    param([string]$Message)
    Write-Host "[ColabImport] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[OK]          $Message" -ForegroundColor Green
}

function Write-WarnMsg {
    param([string]$Message)
    Write-Host "[WARN]        $Message" -ForegroundColor Yellow
}

function Write-ErrMsg {
    param([string]$Message)
    Write-Host "[ERROR]       $Message" -ForegroundColor Red
}

function Test-HasProperty {
    [CmdletBinding()]
    param(
        [object]$Object,
        [string]$PropertyName
    )
    if ($null -eq $Object) {
        return $false
    }
    return ($null -ne $Object.PSObject.Properties[$PropertyName])
}

function Test-SafeRelativePath {
    param([string]$RelPath)
    if ([string]::IsNullOrWhiteSpace($RelPath)) {
        return $false
    }
    if ($RelPath.StartsWith("/") -or $RelPath.StartsWith("\")) {
        return $false
    }
    if ($RelPath -match "^[A-Za-z]:") {
        return $false
    }
    $segments = $RelPath -split "[/\\]"
    foreach ($seg in $segments) {
        if ($seg -eq "..") {
            return $false
        }
    }
    return $true
}

function Resolve-SafeChildPath {
    param(
        [string]$BaseDir,
        [string]$RelPath
    )
    if (-not (Test-SafeRelativePath -RelPath $RelPath)) {
        throw "Unsafe relative path in manifest: '$RelPath'"
    }
    $normalized = $RelPath.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
    $baseFull = [System.IO.Path]::GetFullPath($BaseDir).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
    $combined = [System.IO.Path]::GetFullPath((Join-Path $baseFull $normalized))
    $prefix = $baseFull + [System.IO.Path]::DirectorySeparatorChar
    if (-not $combined.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Path escapes pack root: '$RelPath'"
    }
    return $combined
}

function Test-PngSignature {
    param([string]$FilePath)
    $expected = [byte[]]@(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    $fs = $null
    try {
        $fs = [System.IO.File]::OpenRead($FilePath)
        if ($fs.Length -lt 24) {
            return $false
        }
        $buf = New-Object byte[] 8
        $read = $fs.Read($buf, 0, 8)
        if ($read -lt 8) {
            return $false
        }
        for ($i = 0; $i -lt 8; $i++) {
            if ($buf[$i] -ne $expected[$i]) {
                return $false
            }
        }
        return $true
    } finally {
        if ($null -ne $fs) {
            $fs.Dispose()
        }
    }
}

function Get-PngDimensions {
    param([string]$FilePath)
    $fs = $null
    try {
        $fs = [System.IO.File]::OpenRead($FilePath)
        if ($fs.Length -lt 24) {
            return $null
        }
        $buf = New-Object byte[] 24
        $read = $fs.Read($buf, 0, 24)
        if ($read -lt 24) {
            return $null
        }
        $width = ([int]$buf[16] -shl 24) -bor ([int]$buf[17] -shl 16) -bor ([int]$buf[18] -shl 8) -bor [int]$buf[19]
        $height = ([int]$buf[20] -shl 24) -bor ([int]$buf[21] -shl 16) -bor ([int]$buf[22] -shl 8) -bor [int]$buf[23]
        return [PSCustomObject]@{
            Width  = $width
            Height = $height
        }
    } finally {
        if ($null -ne $fs) {
            $fs.Dispose()
        }
    }
}

function Expand-ZipSafely {
    param(
        [string]$ArchivePath,
        [string]$DestinationDir
    )
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $destFull = [System.IO.Path]::GetFullPath($DestinationDir).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
    $destPrefix = $destFull + [System.IO.Path]::DirectorySeparatorChar
    $archive = $null
    try {
        $archive = [System.IO.Compression.ZipFile]::OpenRead($ArchivePath)
        foreach ($entry in $archive.Entries) {
            $entryRel = $entry.FullName.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $outPath = [System.IO.Path]::GetFullPath((Join-Path $destFull $entryRel))
            if (-not $outPath.StartsWith($destPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                throw "Zip Slip blocked! Malicious entry path: $($entry.FullName)"
            }
            if ([string]::IsNullOrEmpty($entry.Name)) {
                if (-not (Test-Path -LiteralPath $outPath)) {
                    [void](New-Item -ItemType Directory -Path $outPath -Force)
                }
                continue
            }
            $parentDir = Split-Path -Parent $outPath
            if (-not (Test-Path -LiteralPath $parentDir)) {
                [void](New-Item -ItemType Directory -Path $parentDir -Force)
            }
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $outPath, $true)
        }
    } finally {
        if ($null -ne $archive) {
            $archive.Dispose()
        }
    }
}

function Find-LatestBundleInDriveDir {
    param([string]$SearchDir)
    if (-not (Test-Path -LiteralPath $SearchDir)) {
        throw "DriveSyncDir does not exist: $SearchDir"
    }

    $candidates = New-Object System.Collections.Generic.List[object]

    $zips = @(Get-ChildItem -LiteralPath $SearchDir -File -Filter "*.zip" -ErrorAction SilentlyContinue)
    foreach ($z in $zips) {
        $candidates.Add([PSCustomObject]@{
            Path          = $z.FullName
            Kind          = "zip"
            LastWriteTime = $z.LastWriteTimeUtc
        })
    }

    $dirs = @(Get-ChildItem -LiteralPath $SearchDir -Directory -ErrorAction SilentlyContinue)
    foreach ($d in $dirs) {
        $m = Join-Path $d.FullName "colab_drop_manifest.json"
        if (Test-Path -LiteralPath $m) {
            $mItem = Get-Item -LiteralPath $m
            $candidates.Add([PSCustomObject]@{
                Path          = $d.FullName
                Kind          = "dir"
                LastWriteTime = $mItem.LastWriteTimeUtc
            })
        }
    }

    if ($candidates.Count -eq 0) {
        throw "No .zip bundles or unpacked folders with colab_drop_manifest.json found in: $SearchDir"
    }

    $sorted = @($candidates.ToArray() | Sort-Object -Property LastWriteTime -Descending)
    return $sorted[0]
}

function Locate-PackRoot {
    param([string]$ExtractDir)

    $directManifest = Join-Path $ExtractDir "colab_drop_manifest.json"
    if (Test-Path -LiteralPath $directManifest) {
        return $ExtractDir
    }

    $found = @(Get-ChildItem -LiteralPath $ExtractDir -Recurse -File -Filter "colab_drop_manifest.json" -ErrorAction SilentlyContinue)
    if ($found.Count -eq 0) {
        throw "Bundle does not contain colab_drop_manifest.json."
    }
    if ($found.Count -gt 1) {
        $paths = ($found | ForEach-Object { $_.FullName }) -join ", "
        throw "Bundle contains multiple colab_drop_manifest.json files ($paths). Pack exactly one manifest per zip."
    }
    return (Split-Path -Parent $found[0].FullName)
}

function Validate-ColabManifestAndFiles {
    param([string]$PackRoot)

    $manifestPath = Join-Path $PackRoot "colab_drop_manifest.json"
    if (-not (Test-Path -LiteralPath $manifestPath)) {
        throw "Missing colab_drop_manifest.json at: $manifestPath"
    }

    $rawText = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8
    try {
        $manifest = $rawText | ConvertFrom-Json
    } catch {
        throw "Invalid JSON in colab_drop_manifest.json: $($_.Exception.Message)"
    }

    $errors = New-Object System.Collections.Generic.List[string]
    $warnings = New-Object System.Collections.Generic.List[string]

    $requiredTop = @("schema_version", "pack_name", "source", "scale_convention", "normal_convention", "assets")
    foreach ($field in $requiredTop) {
        if (-not (Test-HasProperty -Object $manifest -PropertyName $field)) {
            $errors.Add("Missing required top-level field: '$field'")
        }
    }

    if ($errors.Count -gt 0) {
        throw ("Manifest schema error:`n  - " + ($errors -join "`n  - "))
    }

    if ([int]$manifest.schema_version -ne 1) {
        $errors.Add("Unsupported schema_version '$($manifest.schema_version)'. Expected 1.")
    }

    $packName = [string]$manifest.pack_name
    if ([string]::IsNullOrWhiteSpace($packName) -or ($packName -notmatch "^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")) {
        $errors.Add("Invalid pack_name '$packName'. Must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
    }

    if ([string]::IsNullOrWhiteSpace([string]$manifest.source)) {
        $errors.Add("Field 'source' must be a non-empty string.")
    }

    if ([string]$manifest.scale_convention -ne $ExpectedScaleConvention) {
        $errors.Add("Invalid scale_convention '$($manifest.scale_convention)'. Expected '$ExpectedScaleConvention'.")
    }

    if ([string]$manifest.normal_convention -ne $ExpectedNormalConvention) {
        $errors.Add("Invalid normal_convention '$($manifest.normal_convention)'. Expected '$ExpectedNormalConvention'.")
    }

    $assets = @($manifest.assets)
    if ($assets.Count -eq 0) {
        $errors.Add("Field 'assets' must contain at least one asset entry.")
    }

    $assetSummaries = New-Object System.Collections.Generic.List[object]
    $seenAssetIds = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
    $seenTexPaths = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
    [long]$totalFbxBytes = 0
    [long]$totalTexBytes = 0
    $totalMaterials = 0

    for ($ai = 0; $ai -lt $assets.Count; $ai++) {
        $asset = $assets[$ai]
        $prefix = "assets[$ai]"

        foreach ($af in @("id", "fbx_rel", "nanite", "collision", "materials", "placements")) {
            if (-not (Test-HasProperty -Object $asset -PropertyName $af)) {
                $errors.Add("${prefix}: missing required field '$af'")
            }
        }
        if (-not (Test-HasProperty -Object $asset -PropertyName "id") -or -not (Test-HasProperty -Object $asset -PropertyName "fbx_rel")) {
            continue
        }

        $assetId = [string]$asset.id
        if ([string]::IsNullOrWhiteSpace($assetId) -or ($assetId -notmatch "^SM_[A-Za-z0-9_]+$")) {
            $errors.Add("${prefix}: invalid asset id '$assetId' (expected prefix 'SM_').")
        } elseif (-not $seenAssetIds.Add($assetId)) {
            $errors.Add("${prefix}: duplicate asset id '$assetId'.")
        }

        $fbxRel = [string]$asset.fbx_rel
        [long]$fbxSize = 0
        try {
            $fbxFull = Resolve-SafeChildPath -BaseDir $PackRoot -RelPath $fbxRel
            if (-not (Test-Path -LiteralPath $fbxFull -PathType Leaf)) {
                $errors.Add("${prefix} ($assetId): FBX file not found: $fbxRel")
            } else {
                $fbxInfo = Get-Item -LiteralPath $fbxFull
                if ($fbxInfo.Length -le 0) {
                    $errors.Add("${prefix} ($assetId): FBX file is 0 bytes: $fbxRel")
                } else {
                    $fbxSize = $fbxInfo.Length
                    $totalFbxBytes += $fbxSize
                }
            }
        } catch {
            $errors.Add("${prefix} ($assetId): $($_.Exception.Message)")
        }

        $mats = @()
        if ((Test-HasProperty -Object $asset -PropertyName "materials") -and ($null -ne $asset.materials)) {
            $mats = @($asset.materials)
        }
        if ($mats.Count -eq 0) {
            $errors.Add("${prefix} ($assetId): 'materials' must contain at least one material slot.")
        }

        $sssTags = New-Object System.Collections.Generic.List[string]
        $texCountForAsset = 0

        for ($mi = 0; $mi -lt $mats.Count; $mi++) {
            $mat = $mats[$mi]
            $mprefix = "${prefix}.materials[$mi]"
            $totalMaterials++

            foreach ($mf in @("slot_name", "albedo_rel", "normal_rel", "roughness_rel", "metallic_rel", "ao_rel", "is_skin_sss", "is_paper_sss")) {
                if (-not (Test-HasProperty -Object $mat -PropertyName $mf)) {
                    $errors.Add("${mprefix}: missing required field '$mf'")
                }
            }
            if ((Test-HasProperty -Object $mat -PropertyName "is_skin_sss") -and ([bool]$mat.is_skin_sss)) {
                if (-not $sssTags.Contains("SkinSSS")) { $sssTags.Add("SkinSSS") }
            }
            if ((Test-HasProperty -Object $mat -PropertyName "is_paper_sss") -and ([bool]$mat.is_paper_sss)) {
                if (-not $sssTags.Contains("PaperSSS")) { $sssTags.Add("PaperSSS") }
            }

            $requiredTexFields = @("albedo_rel", "normal_rel", "roughness_rel")
            $optionalTexFields = @("metallic_rel", "ao_rel")

            foreach ($tf in ($requiredTexFields + $optionalTexFields)) {
                if (-not (Test-HasProperty -Object $mat -PropertyName $tf)) {
                    continue
                }
                $relVal = $mat.$tf
                $isRequired = ($requiredTexFields -contains $tf)

                if ($null -eq $relVal -or [string]::IsNullOrWhiteSpace([string]$relVal)) {
                    if ($isRequired) {
                        $errors.Add("${mprefix}: required texture '$tf' is empty.")
                    }
                    continue
                }

                $texRel = [string]$relVal
                if ($tf -eq "normal_rel" -and ($texRel -notmatch "(?i)(_N_DX|_dx\.png|_normal_dx)")) {
                    $warnings.Add("${mprefix}: normal map '$texRel' does not carry '_N_DX' suffix; verify it is DirectX (-Y) green.")
                }

                try {
                    $texFull = Resolve-SafeChildPath -BaseDir $PackRoot -RelPath $texRel
                    if (-not (Test-Path -LiteralPath $texFull -PathType Leaf)) {
                        $errors.Add("${mprefix}: texture '$tf' not found: $texRel")
                        continue
                    }
                    $texInfo = Get-Item -LiteralPath $texFull
                    if ($texInfo.Length -le 0) {
                        $errors.Add("${mprefix}: texture '$tf' is 0 bytes: $texRel")
                        continue
                    }
                    if ($texFull.EndsWith(".png", [System.StringComparison]::OrdinalIgnoreCase)) {
                        if (-not (Test-PngSignature -FilePath $texFull)) {
                            $errors.Add("${mprefix}: texture '$tf' has invalid PNG header: $texRel")
                            continue
                        }
                        $dims = Get-PngDimensions -FilePath $texFull
                        if ($null -eq $dims -or $dims.Width -le 0 -or $dims.Height -le 0) {
                            $errors.Add("${mprefix}: texture '$tf' has invalid PNG dimensions: $texRel")
                            continue
                        }
                    }
                    $texCountForAsset++
                    if ($seenTexPaths.Add($texFull)) {
                        $totalTexBytes += $texInfo.Length
                    }
                } catch {
                    $errors.Add("${mprefix}: $($_.Exception.Message)")
                }
            }
        }

        $assetSummaries.Add([PSCustomObject]@{
            Id          = $assetId
            FbxKB       = [math]::Round(($fbxSize / 1024.0), 1)
            Materials   = $mats.Count
            Textures    = $texCountForAsset
            Nanite      = [bool]$asset.nanite
            Collision   = [bool]$asset.collision
            SSS         = if ($sssTags.Count -gt 0) { $sssTags -join "+" } else { "-" }
            Placements  = if ($null -ne $asset.placements) { @($asset.placements).Count } else { 0 }
        })
    }

    if ($errors.Count -gt 0) {
        throw ("Colab bundle validation FAILED with $($errors.Count) error(s):`n  - " + ($errors -join "`n  - "))
    }

    return [PSCustomObject]@{
        Manifest       = $manifest
        PackName       = $packName
        Source         = [string]$manifest.source
        AssetSummaries = $assetSummaries.ToArray()
        Warnings       = $warnings.ToArray()
        TotalFbxBytes  = $totalFbxBytes
        TotalTexBytes  = $totalTexBytes
        UniqueTexCount = $seenTexPaths.Count
        TotalMaterials = $totalMaterials
    }
}

# ==============================================================================
# MAIN EXECUTION
# ==============================================================================

$selectedPath = ""
$selectedKind = ""

if (-not [string]::IsNullOrWhiteSpace($ZipPath)) {
    if (-not (Test-Path -LiteralPath $ZipPath)) {
        Write-ErrMsg "Specified -ZipPath does not exist: $ZipPath"
        exit 1
    }
    $item = Get-Item -LiteralPath $ZipPath
    $selectedPath = $item.FullName
    if ($item.PSIsContainer) {
        $selectedKind = "dir"
    } else {
        $selectedKind = "zip"
    }
} elseif (-not [string]::IsNullOrWhiteSpace($DriveSyncDir)) {
    Write-Info "Scanning DriveSyncDir for latest Colab drop bundle: $DriveSyncDir"
    $latest = Find-LatestBundleInDriveDir -SearchDir $DriveSyncDir
    $selectedPath = $latest.Path
    $selectedKind = $latest.Kind
    Write-Info "Selected latest bundle ($selectedKind): $selectedPath"
} else {
    Write-ErrMsg "Provide either -ZipPath <path_to_zip_or_dir> or -DriveSyncDir <google_drive_folder>."
    exit 1
}

$tempStage = Join-Path ([System.IO.Path]::GetTempPath()) ("xf404_colab_import_" + [System.Guid]::NewGuid().ToString("N"))
[void](New-Item -ItemType Directory -Path $tempStage -Force)

try {
    $packRoot = ""
    if ($selectedKind -eq "zip") {
        Write-Info "Extracting zip to staging area: $selectedPath"
        Expand-ZipSafely -ArchivePath $selectedPath -DestinationDir $tempStage
        $packRoot = Locate-PackRoot -ExtractDir $tempStage
    } else {
        Write-Info "Inspecting unpacked bundle directory: $selectedPath"
        $packRoot = Locate-PackRoot -ExtractDir $selectedPath
    }

    Write-Info "Validating colab_drop_manifest.json, FBX meshes, and DirectX (-Y) PNG textures..."
    $validation = Validate-ColabManifestAndFiles -PackRoot $packRoot

    foreach ($w in $validation.Warnings) {
        Write-WarnMsg $w
    }

    $destPackName = $validation.PackName
    if (-not [string]::IsNullOrWhiteSpace($PackNameOverride)) {
        if ($PackNameOverride -notmatch "^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$") {
            throw "Invalid -PackNameOverride '$PackNameOverride'. Must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$"
        }
        $destPackName = $PackNameOverride
    }

    if (-not (Test-Path -LiteralPath $TargetRoot)) {
        [void](New-Item -ItemType Directory -Path $TargetRoot -Force)
    }

    $destDir = Join-Path $TargetRoot $destPackName
    if (Test-Path -LiteralPath $destDir) {
        if (-not $Force) {
            throw "Destination pack already exists: $destDir (re-run with -Force to replace it)."
        }
        Write-WarnMsg "Replacing existing pack directory (-Force): $destDir"
        Remove-Item -LiteralPath $destDir -Recurse -Force
    }

    Write-Info "Installing verified pack to: $destDir"
    [void](New-Item -ItemType Directory -Path $destDir -Force)
    Get-ChildItem -LiteralPath $packRoot -Force | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $destDir -Recurse -Force
    }

    $fbxMB = [math]::Round(($validation.TotalFbxBytes / 1MB), 2)
    $texMB = [math]::Round(($validation.TotalTexBytes / 1MB), 2)

    Write-Host ""
    Write-Ok "Colab bundle verified and installed!"
    Write-Host ("  Pack Name   : {0}" -f $destPackName)
    Write-Host ("  Source      : {0}" -f $validation.Source)
    Write-Host ("  Conventions : {0} | {1}" -f $ExpectedScaleConvention, $ExpectedNormalConvention)
    Write-Host ("  Destination : {0}" -f $destDir)
    Write-Host ("  Totals      : {0} asset(s) ({1} MB FBX) | {2} material slot(s) | {3} unique PNG(s) ({4} MB)" -f `
        $validation.AssetSummaries.Count, $fbxMB, $validation.TotalMaterials, $validation.UniqueTexCount, $texMB)
    Write-Host ""
    $validation.AssetSummaries | Format-Table -AutoSize | Out-String | Write-Host

    if ($SyncUE5) {
        if (-not (Test-Path -LiteralPath $RunBuildScript)) {
            throw "Cannot run -SyncUE5: build script not found at $RunBuildScript"
        }
        Write-Info "Triggering UE 5.9 incremental asset import (-Mode incremental, -NullRHI, ZERO GPU capture)..."
        $syncArgs = @("-Mode", "incremental")
        if (-not [string]::IsNullOrWhiteSpace($EngineDir)) {
            $syncArgs += @("-EngineDir", $EngineDir)
        }
        & $RunBuildScript @syncArgs
        if ($LASTEXITCODE -ne 0) {
            throw "UE 5.9 incremental sync failed with exit code $LASTEXITCODE"
        }
        Write-Ok "UE 5.9 incremental sync finished (/Game/ColabDrops/$destPackName/)."
    } else {
        Write-Info "Next step (fast CPU-only incremental UE 5.9 import, zero GPU load):"
        Write-Host "  .\run_build_demo.ps1 -Mode incremental" -ForegroundColor Gray
    }
} finally {
    if (Test-Path -LiteralPath $tempStage) {
        Remove-Item -LiteralPath $tempStage -Recurse -Force -ErrorAction SilentlyContinue
    }
}
