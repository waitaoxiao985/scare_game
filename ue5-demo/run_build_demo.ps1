#Requires -Version 5.1
<#
.SYNOPSIS
    Xingfuli 404 (1999) - UE5 Lumen + Nanite P.T.-Style 1F Corridor Demo
    One-click UE5 (5.3 ~ 5.9+) detector, E:\UE_DDC cache redirection,
    project version sync, headless auto-assembler & launcher.

.EXAMPLE
    .\run_build_demo.ps1                            # Fast Incremental Mode (-NullRHI, zero GPU load, skips unchanged assets!)
    .\run_build_demo.ps1 -Mode gameplay-only        # Ultra-fast Blueprint/HUD/Level update only (0 asset/material reimports)
    .\run_build_demo.ps1 -Mode level-only           # Fast actor/lighting/ColabDrops level update only
    .\run_build_demo.ps1 -Mode materials-only       # Recompile only changed materials
    .\run_build_demo.ps1 -Mode full -ForceReimport  # Legacy full rebuild (only when explicitly needed)
    .\run_build_demo.ps1 -Capture -Shot 1           # Capture ONLY 1 single Hero Shot (cool GPU!)
    .\run_build_demo.ps1 -CaptureOnly -Shot 1       # Capture ONLY Shot 1 on existing level
    .\run_build_demo.ps1 -Play                      # One-click standalone game (borderless by default) straight into Main Menu (Esc pauses!)
    .\run_build_demo.ps1 -Play -Shipping            # Fast-launch local prebuilt Win64 Shipping executable (~2-3s boot, if packaged)
    .\run_build_demo.ps1 -SkipBuild -Launch         # Open UnrealEditor directly without rebuilding
    .\run_build_demo.ps1 -EngineDir "E:\UE\UE_5.9" -Launch
    .\run_build_demo.ps1 -DdcDir "E:\UE_DDC" -Launch
#>
[CmdletBinding()]
param(
    [string]$EngineDir = "",
    [string]$DdcDir = "",
    [ValidateSet("incremental", "gameplay-only", "level-only", "materials-only", "full")]
    [string]$Mode = "incremental",
    [switch]$ForceReimport,
    [switch]$UseGPU,
    [string]$Shot = "",
    [switch]$Launch,
    [switch]$Play,
    [switch]$Shipping,
    [string]$ShippingExePath = "",
    [switch]$Capture,
    [switch]$CaptureOnly,
    [switch]$SkipBuild,
    [switch]$NullRHI,
    [switch]$VerifyOnly,
    [string]$PlayMap = "/Game/Maps/L_MainMenu",
    [int]$PlaySeconds = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
    # Ignore console encoding error in non-interactive hosts
}

$ProjectDir    = Split-Path -Parent $MyInvocation.MyCommand.Path
$UProjectPath  = Join-Path $ProjectDir "Xingfuli404Demo.uproject"
$BuildScript   = Join-Path $ProjectDir "Scripts\build_pt_demo.py"
$ShotsDir      = Join-Path $ProjectDir "Saved\PTDemoShots"
$AssetManifest = Join-Path $ProjectDir "RawAssets\asset_manifest.json"
$MeshManifest  = Join-Path $ProjectDir "RawAssets\Meshes\mesh_manifest.json"

function Write-Info {
    param([string]$Message)
    Write-Host "[UE5-Demo] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[OK]       $Message" -ForegroundColor Green
}

function Write-WarnMsg {
    param([string]$Message)
    Write-Host "[WARN]     $Message" -ForegroundColor Yellow
}

function Write-ErrMsg {
    param([string]$Message)
    Write-Host "[ERROR]    $Message" -ForegroundColor Red
}

function ConvertTo-UE5VersionInfo {
    param([string]$VersionText)
    if ([string]::IsNullOrWhiteSpace($VersionText)) {
        return $null
    }
    if ($VersionText.Trim() -match "^(\d+)\.(\d+)(?:\.(\d+))?") {
        $major = [int]$Matches[1]
        $minor = [int]$Matches[2]
        $patch = 0
        if ($Matches.Count -ge 4 -and -not [string]::IsNullOrWhiteSpace($Matches[3])) {
            $patch = [int]$Matches[3]
        }
        return [PSCustomObject]@{
            Major     = $major
            Minor     = $minor
            Patch     = $patch
            ShortText = ("{0}.{1}" -f $major, $minor)
            SortScore = ($major * 1000000) + ($minor * 1000) + $patch
        }
    }
    return $null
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
            # Fallback to folder name parsing below
        }
    }
    if ($RootPath -match "UE[_ -]?(5\.\d+)") {
        return $Matches[1]
    }
    return ""
}

function Test-ValidUE5Root {
    param([string]$Candidate)
    if ([string]::IsNullOrWhiteSpace($Candidate)) {
        return $false
    }
    $trimmed = $Candidate.Trim().TrimEnd('\', '/')
    if (-not (Test-Path -LiteralPath $trimmed)) {
        return $false
    }
    $editorCmd = Join-Path $trimmed "Engine\Binaries\Win64\UnrealEditor-Cmd.exe"
    $editorGui = Join-Path $trimmed "Engine\Binaries\Win64\UnrealEditor.exe"
    if (-not (Test-Path -LiteralPath $editorCmd)) {
        return $false
    }
    if (-not (Test-Path -LiteralPath $editorGui)) {
        return $false
    }
    $ver = Get-EngineVersionFromDir -RootPath $trimmed
    $verInfo = ConvertTo-UE5VersionInfo -VersionText $ver
    if ($null -eq $verInfo) {
        return $false
    }
    # Support any Unreal Engine 5.3+ release (5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10+)
    if ($verInfo.Major -ne 5 -or $verInfo.Minor -lt 3) {
        return $false
    }
    return $true
}

function Find-UE5Installation {
    param([string]$PreferredDir)

    $candidates = New-Object System.Collections.Generic.List[string]
    $envPreferred = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)

    if (-not [string]::IsNullOrWhiteSpace($PreferredDir)) {
        $candidates.Add($PreferredDir)
    }
    if (-not [string]::IsNullOrWhiteSpace($env:UE5_ROOT)) {
        $normEnv = $env:UE5_ROOT.Trim().TrimEnd('\', '/')
        $candidates.Add($normEnv)
        [void]$envPreferred.Add($normEnv)
    }
    if (-not [string]::IsNullOrWhiteSpace($env:UNREAL_ENGINE_ROOT)) {
        $normEnv2 = $env:UNREAL_ENGINE_ROOT.Trim().TrimEnd('\', '/')
        $candidates.Add($normEnv2)
        [void]$envPreferred.Add($normEnv2)
    }

    # 1. Epic Games Launcher manifest (dynamic: matches UE_5.3 ~ UE_5.9+ / any 5.x)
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
            Write-WarnMsg "Failed to parse LauncherInstalled.dat: $($_.Exception.Message)"
        }
    }

    # 2. Windows Registry (dynamic enumeration of ALL HKLM Unreal Engine\* subkeys + HKCU custom builds)
    $hklmBases = @(
        "HKLM:\SOFTWARE\EpicGames\Unreal Engine",
        "HKLM:\SOFTWARE\WOW6432Node\EpicGames\Unreal Engine"
    )
    foreach ($regBase in $hklmBases) {
        if (-not (Test-Path -LiteralPath $regBase)) {
            continue
        }
        try {
            $subKeys = @(Get-ChildItem -LiteralPath $regBase -ErrorAction SilentlyContinue)
            foreach ($sk in $subKeys) {
                try {
                    $props = Get-ItemProperty -LiteralPath $sk.PSPath -ErrorAction SilentlyContinue
                    if ($null -ne $props -and $null -ne $props.PSObject.Properties["InstalledDirectory"]) {
                        $instDir = [string]$props.InstalledDirectory
                        if (-not [string]::IsNullOrWhiteSpace($instDir)) {
                            $candidates.Add($instDir)
                        }
                    }
                } catch {
                    # Ignore unreadable subkey
                }
            }
        } catch {
            # Ignore unreadable registry hive
        }
    }

    $hkcuBuilds = "HKCU:\SOFTWARE\Epic Games\Unreal Engine\Builds"
    if (Test-Path -LiteralPath $hkcuBuilds) {
        try {
            $buildProps = Get-ItemProperty -LiteralPath $hkcuBuilds -ErrorAction SilentlyContinue
            if ($null -ne $buildProps) {
                foreach ($p in $buildProps.PSObject.Properties) {
                    if ($p.Name -notlike "PS*" -and $p.Value -is [string] -and -not [string]::IsNullOrWhiteSpace($p.Value)) {
                        $candidates.Add($p.Value)
                    }
                }
            }
        } catch {
            # Ignore unreadable registry key
        }
    }

    # 3. Dynamic disk scan across E/D/C/F/G drives (finds any UE_5.x folder automatically)
    $drives = @("E:", "D:", "C:", "F:", "G:")
    $parentSubs = @(
        "Program Files\Epic Games",
        "Epic Games",
        "EpicGames",
        "UnrealEngine",
        "Unreal",
        ""
    )
    foreach ($drv in $drives) {
        $drvRoot = "$drv\"
        if (-not (Test-Path -LiteralPath $drvRoot)) {
            continue
        }
        foreach ($sub in $parentSubs) {
            $searchBase = if ([string]::IsNullOrWhiteSpace($sub)) { $drvRoot } else { Join-Path $drvRoot $sub }
            if (-not (Test-Path -LiteralPath $searchBase)) {
                continue
            }
            try {
                $dirs = @(Get-ChildItem -LiteralPath $searchBase -Directory -Filter "UE*5*" -ErrorAction SilentlyContinue)
                foreach ($d in $dirs) {
                    if ($d.Name -match "^UE[_ -]?5\.\d+") {
                        $candidates.Add($d.FullName)
                    }
                }
            } catch {
                # Ignore inaccessible folders
            }
        }
    }

    # Deduplicate and rank: manual -EngineDir wins, otherwise highest UE 5.x version (e.g., 5.9 > 5.8 > ... > 5.3)
    $seen = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
    $validInstalls = New-Object System.Collections.Generic.List[PSCustomObject]
    $preferredNorm = ""
    if (-not [string]::IsNullOrWhiteSpace($PreferredDir)) {
        $preferredNorm = $PreferredDir.Trim().TrimEnd('\', '/')
    }

    foreach ($cand in $candidates) {
        if ([string]::IsNullOrWhiteSpace($cand)) {
            continue
        }
        $norm = $cand.Trim().TrimEnd('\', '/')
        if (-not $seen.Add($norm)) {
            continue
        }
        if (Test-ValidUE5Root -Candidate $norm) {
            $ver = Get-EngineVersionFromDir -RootPath $norm
            $verInfo = ConvertTo-UE5VersionInfo -VersionText $ver
            if ($null -eq $verInfo) {
                continue
            }
            $isManual = 0
            if (-not [string]::IsNullOrWhiteSpace($preferredNorm) -and $norm.Equals($preferredNorm, [System.StringComparison]::OrdinalIgnoreCase)) {
                $isManual = 1
            }
            $isEnv = 0
            if ($envPreferred.Contains($norm)) {
                $isEnv = 1
            }
            $validInstalls.Add([PSCustomObject]@{
                Root      = $norm
                Version   = $verInfo.ShortText
                SortScore = $verInfo.SortScore
                IsManual  = $isManual
                IsEnv     = $isEnv
                EditorCmd = Join-Path $norm "Engine\Binaries\Win64\UnrealEditor-Cmd.exe"
                EditorGui = Join-Path $norm "Engine\Binaries\Win64\UnrealEditor.exe"
            })
        }
    }

    if ($validInstalls.Count -eq 0) {
        return $null
    }

    $sorted = @($validInstalls | Sort-Object -Property @(
        @{ Expression = "IsManual";  Descending = $true },
        @{ Expression = "SortScore"; Descending = $true },
        @{ Expression = "IsEnv";     Descending = $true }
    ))
    return $sorted[0]
}

function Resolve-LocalDdcPath {
    param([string]$RequestedDdcDir)

    if (-not [string]::IsNullOrWhiteSpace($RequestedDdcDir)) {
        return $RequestedDdcDir.Trim().TrimEnd('\', '/')
    }
    $existingEnv = [System.Environment]::GetEnvironmentVariable("UE-LocalDataCachePath")
    if (-not [string]::IsNullOrWhiteSpace($existingEnv)) {
        return $existingEnv.Trim().TrimEnd('\', '/')
    }
    if (Test-Path -LiteralPath "E:\") {
        return "E:\UE_DDC"
    }
    return (Join-Path $ProjectDir "Saved\LocalDDC")
}

function Initialize-LocalDdcCache {
    param(
        [string]$RequestedDdcDir,
        [switch]$DryRun
    )
    $ddcPath = Resolve-LocalDdcPath -RequestedDdcDir $RequestedDdcDir
    if (-not $DryRun) {
        if (-not (Test-Path -LiteralPath $ddcPath)) {
            New-Item -ItemType Directory -Path $ddcPath -Force | Out-Null
            Write-Info "Created Local DDC / Zen cache directory: $ddcPath"
        }
        # Set official UE 5.3-5.9+ hyphenated env var (read by both Zen.AutoLaunch and DerivedDataBackendGraph)
        [System.Environment]::SetEnvironmentVariable("UE-LocalDataCachePath", $ddcPath, "Process")
        Write-Ok "Redirected UE-LocalDataCachePath -> $ddcPath (C: drive protected from DDC/Zen bloat)"
    }
    return $ddcPath
}

function Sync-UProjectEngineAssociation {
    param(
        [string]$ProjectFile,
        [string]$EngineVersion
    )
    $raw = Get-Content -LiteralPath $ProjectFile -Raw -Encoding UTF8
    $obj = $raw | ConvertFrom-Json
    if ($obj.EngineAssociation -ne $EngineVersion) {
        $obj.EngineAssociation = $EngineVersion
        $jsonOut = $obj | ConvertTo-Json -Depth 10
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($ProjectFile, $jsonOut + "`r`n", $utf8NoBom)
        Write-Ok "Synced Xingfuli404Demo.uproject EngineAssociation -> '$EngineVersion'"
    } else {
        Write-Info "Xingfuli404Demo.uproject already bound to UE $EngineVersion"
    }
}

function Show-InstallGuide {
    Write-Host ""
    Write-Host "==================================================================" -ForegroundColor Yellow
    Write-Host "  未检测到本机安装的 Unreal Engine 5 (支持 UE 5.3 ~ 5.9+)" -ForegroundColor Yellow
    Write-Host "==================================================================" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "请按以下步骤安装 UE5（本 Demo 为纯蓝图 + Python 装配，无需安装 Visual Studio）：" -ForegroundColor White
    Write-Host "  1. 打开 Epic Games Launcher -> 左侧选择「虚幻引擎 (Unreal Engine)」->「库 (Library)」" -ForegroundColor Gray
    Write-Host "  2. 点击「引擎版本」旁的 '+' 号，选择 UE 5.9（或任意 UE 5.3+，脚本自动优先选用最高版本）" -ForegroundColor Gray
    Write-Host "  3. 安装路径推荐选 E 盘（如 E:\EpicGames\UE_5.9），在「选项」中可取消勾选" -ForegroundColor Gray
    Write-Host "     Android / iOS / Linux / 编辑器调试符号，将占用压缩到约 30~40 GB" -ForegroundColor Gray
    Write-Host "  4. 安装完成后，回到本目录重新执行一键构建并打开 Demo（会自动将本地 DDC 缓存导向 E:\UE_DDC 护住 C 盘）：" -ForegroundColor Gray
    Write-Host ""
    Write-Host "     .\run_build_demo.ps1 -Launch" -ForegroundColor Green
    Write-Host ""
    Write-Host "  如需顺便自动拍摄 4 张 1280x720 UE5 Lumen 实机图：" -ForegroundColor Gray
    Write-Host "     .\run_build_demo.ps1 -Capture" -ForegroundColor Green
    Write-Host ""
    Write-Host "  如安装在非标准路径，可显式指定：" -ForegroundColor Gray
    Write-Host "     .\run_build_demo.ps1 -EngineDir `"E:\EpicGames\UE_5.9`" -Launch" -ForegroundColor Green
    Write-Host ""
}

function Test-Prerequisites {
    $ok = $true
    foreach ($req in @($UProjectPath, $BuildScript, $AssetManifest, $MeshManifest)) {
        if (-not (Test-Path -LiteralPath $req)) {
            Write-ErrMsg "Missing required file: $req"
            $ok = $false
        }
    }
    return $ok
}

function Resolve-LocalShippingExe {
    param([string]$RequestedExe)

    $candidates = New-Object System.Collections.Generic.List[string]
    if (-not [string]::IsNullOrWhiteSpace($RequestedExe)) {
        $candidates.Add($RequestedExe.Trim())
    }
    $candidates.Add("E:\UE_Builds\Xingfuli404_UE5\Windows\Xingfuli404.exe")
    $candidates.Add("E:\UE_Builds\Xingfuli404_UE5\Windows\Xingfuli404Demo.exe")
    $candidates.Add((Join-Path $ProjectDir "Saved\StagedBuilds\Windows\Xingfuli404.exe"))
    $candidates.Add((Join-Path $ProjectDir "Saved\StagedBuilds\Windows\Xingfuli404Demo.exe"))

    foreach ($cand in $candidates) {
        if (-not [string]::IsNullOrWhiteSpace($cand) -and (Test-Path -LiteralPath $cand -PathType Leaf)) {
            return $cand
        }
    }
    return ""
}

# --- Entrypoint ---
Write-Info "Project workspace: $ProjectDir"

# Fast-path: -Play -Shipping launches a packaged Win64 Shipping build directly (~2-3s boot, IoStore + ZenLoader)
# without touching UnrealEditor or DDC. Default double-click (without -Shipping) keeps live Editor -game behavior.
if ($Play -and $Shipping) {
    $shipExe = Resolve-LocalShippingExe -RequestedExe $ShippingExePath
    if (-not [string]::IsNullOrWhiteSpace($shipExe)) {
        Write-Ok "Fast-launching local Shipping build: $shipExe"
        $shipArgs = @("-notraceserver", "-notracethreading")
        if ($PlaySeconds -gt 0) {
            $shipSmokeArgs = $shipArgs + @("-Windowed", "-ResX=1280", "-ResY=720", "-RenderOffScreen", "-unattended", "-nosplash")
            Write-Info "Timed Shipping smoke run for $PlaySeconds s..."
            $shipProc = Start-Process -FilePath $shipExe -ArgumentList $shipSmokeArgs -PassThru
            Start-Sleep -Seconds $PlaySeconds
            $stillRunning = -not $shipProc.HasExited
            if ($stillRunning) {
                Write-WarnMsg "Shipping smoke process still running after $PlaySeconds s -> killing process tree of PID $($shipProc.Id)."
                & taskkill /PID $shipProc.Id /T /F | Out-Null
            } else {
                Write-Ok "Shipping smoke process exited cleanly (exit code $($shipProc.ExitCode)) within $PlaySeconds s."
            }
            exit 0
        } else {
            Start-Process -FilePath $shipExe -ArgumentList $shipArgs
            Write-Ok "Shipping build launched -> $shipExe"
            exit 0
        }
    } else {
        Write-WarnMsg "No packaged Shipping build found (run .\package_ue5_shipping.ps1 first). Falling back to Editor -game launch."
    }
}

if (-not (Test-Prerequisites)) {
    Write-ErrMsg "Pre-flight check failed. Please ensure RawAssets manifests and Scripts\build_pt_demo.py exist."
    exit 1
}
Write-Ok "Pre-flight check passed (uproject, build_pt_demo.py, asset_manifest.json, mesh_manifest.json)."

if ($VerifyOnly) {
    $plannedDdc = Initialize-LocalDdcCache -RequestedDdcDir $DdcDir -DryRun
    Write-Info "Planned Local DDC / Zen cache path: $plannedDdc"
    $detectedPreview = Find-UE5Installation -PreferredDir $EngineDir
    if ($null -ne $detectedPreview) {
        Write-Ok ("Detected Unreal Engine {0} at: {1}" -f $detectedPreview.Version, $detectedPreview.Root)
    } else {
        Write-Info "No installed UE 5.3+ detected yet (normal while UE 5.9 is still downloading)."
    }
    Write-Ok "VerifyOnly mode complete."
    exit 0
}

$ue5 = Find-UE5Installation -PreferredDir $EngineDir
if ($null -eq $ue5) {
    Show-InstallGuide
    exit 2
}

Write-Ok ("Detected Unreal Engine {0} at: {1}" -f $ue5.Version, $ue5.Root)
$ActiveDdcPath = Initialize-LocalDdcCache -RequestedDdcDir $DdcDir
Sync-UProjectEngineAssociation -ProjectFile $UProjectPath -EngineVersion $ue5.Version

# RawAssets is a generated directory. A clean build can recreate the playable
# wardrobe from the original scene without requiring a separate Blender export.
function Initialize-WardrobeMeshes {
    $raw = Join-Path $ProjectDir "RawAssets\BlenderProps_1F"
    $files = @("wardrobe.json", "SM_Blender_Wardrobe_Body.fbx",
        "SM_Blender_Wardrobe_Left.fbx", "SM_Blender_Wardrobe_Right.fbx",
        "Textures\T_Wardrobe_Walnut_N.png", "Textures\T_Wardrobe_Walnut_BC.png",
        "Textures\T_Wardrobe_Walnut_R.png", "Textures\T_Wardrobe_Worn_BC.png",
        "Textures\T_Wardrobe_Worn_R.png")
    $missing = @($files | Where-Object { -not (Test-Path -LiteralPath (Join-Path $raw $_) -PathType Leaf) })
    if ($missing.Count -eq 0) { return }

    $source = Join-Path $ProjectDir "..\art-source\blender\scenes\prop_wardrobe_90s.blend"
    $blender = "F:\Blender\blender-4.5.17-windows-x64\blender.exe"
    if (-not (Test-Path -LiteralPath $blender -PathType Leaf)) {
        $command = Get-Command "blender.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $command) { throw "Install Blender 4.5 or restore the exported wardrobe files in $raw." }
        $blender = $command.Source
    }
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing wardrobe source $source" }
    Write-Info "Exporting the original Blender wardrobe for UE5..."
    & $blender -b --factory-startup --python-exit-code 1 -P (Join-Path $ProjectDir "scripts\export_blender_wardrobe.py")
    if ($LASTEXITCODE -ne 0) { throw "Wardrobe export failed (exit $LASTEXITCODE)." }
}

# Step 1: Headless assembly (defaults to fast Incremental Mode + -NullRHI so laptop GPU stays cool!)
# A previous local install may already have the menu and 1F, but still lack the new tape map.
$autoSkipForPlay = $Play.IsPresent -and (-not $ForceReimport.IsPresent)
if ($autoSkipForPlay) {
    $cookConfig = Join-Path $ProjectDir 'Config\DefaultGame.ini'
    $entryMaps = @(Select-String -LiteralPath $cookConfig -Pattern '^\+MapsToCook=\(FilePath="/Game/Maps/([^"]+)"\)' |
        ForEach-Object { $_.Matches[0].Groups[1].Value })
    $autoSkipForPlay = $entryMaps.Count -gt 0
    foreach ($entryMap in $entryMaps) {
        if (-not (Test-Path -LiteralPath (Join-Path $ProjectDir "Content\Maps\$entryMap.umap") -PathType Leaf)) {
            $autoSkipForPlay = $false
            break
        }
    }
}
if (-not $SkipBuild -and -not $CaptureOnly -and -not $autoSkipForPlay) {
    if ($Mode -ne "materials-only") { Initialize-WardrobeMeshes }
    $useOffscreenGpu = $UseGPU.IsPresent -and (-not $NullRHI.IsPresent)
    $rhiModeLabel = if ($useOffscreenGpu) { "-RenderOffScreen (GPU)" } else { "-NullRHI (0% GPU load)" }
    Write-Info "Running UE5 Python assembly (Mode=$Mode, ForceReimport=$($ForceReimport.IsPresent), RHI=$rhiModeLabel)..."

    $env:PT_DEMO_MODE = "build"
    $env:PT_DEMO_BUILD_SCOPE = $Mode
    $env:PT_DEMO_FORCE_REIMPORT = if ($ForceReimport.IsPresent -or $Mode -eq "full") { "1" } else { "0" }
    $env:PT_DEMO_PROJECT_DIR = $ProjectDir
    $env:PT_DEMO_SHOTS_DIR = $ShotsDir
    # Pure Blueprint project: skip synchronous UBT -Mode=ValidatePlatforms (~2.25s boot stall per run)
    [System.Environment]::SetEnvironmentVariable("UE_SKIP_UBT_SDK_SETUP", "1", "Process")

    $cmdArgs = @(
        $UProjectPath,
        "-ExecutePythonScript=$BuildScript",
        "-LocalDataCachePath=$ActiveDdcPath",
        "-Unattended",
        "-NoPause",
        "-NoSplash",
        "-NoSound",
        "-notraceserver",
        "-notracethreading",
        "-traceautostart=false",
        "-NoLiveCoding",
        "-UTF8Output",
        "-FullStdOutLogOutput"
    )
    if ($useOffscreenGpu) {
        $cmdArgs += "-RenderOffScreen"
    } else {
        $cmdArgs += "-NullRHI"
    }

    & $ue5.EditorCmd @cmdArgs
    $buildExit = $LASTEXITCODE
    if ($buildExit -ne 0) {
        Write-ErrMsg "UnrealEditor-Cmd exited with code $buildExit. Check Saved\Logs\Xingfuli404Demo.log for details."
        exit $buildExit
    }
    Write-Ok "UE5 assembly complete (Mode=$Mode, RHI=$rhiModeLabel) -> /Game/Maps/L_MainMenu + /Game/Maps/L_1F_PTDemo!"
}

# Step 2: Optional explicit Lumen HighResShot capture (NEVER auto-runs; defaults to single Hero Shot 1!)
if ($Capture -or $CaptureOnly) {
    if (-not (Test-Path -LiteralPath $ShotsDir)) {
        New-Item -ItemType Directory -Path $ShotsDir -Force | Out-Null
    }
    $resolvedShot = if ([string]::IsNullOrWhiteSpace($Shot)) { "1" } else { $Shot.Trim() }
    Write-Info "Launching GPU UnrealEditor for Lumen HighResShot capture (Shot=$resolvedShot) -> $ShotsDir"

    $env:PT_DEMO_MODE = "capture"
    $env:PT_DEMO_SHOTS = $resolvedShot
    $env:PT_DEMO_PROJECT_DIR = $ProjectDir
    $env:PT_DEMO_SHOTS_DIR = $ShotsDir

    $buildScriptFwd = $BuildScript.Replace('\', '/')
    # Note: -ExecutePythonScript forces UnrealEditor to issue QUIT_EDITOR immediately after script return,
    # before Slate post-tick callbacks can render Lumen frames. -ExecCmds="py <script>" runs inside the
    # live editor viewport and lets build_pt_demo.py drive Lumen warmup and quit cleanly when done.
    $capArgs = @(
        "`"$UProjectPath`"",
        "/Game/Maps/L_1F_PTDemo",
        "`"-ExecCmds=py $buildScriptFwd`"",
        "`"-LocalDataCachePath=$ActiveDdcPath`"",
        "-ResX=1280",
        "-ResY=720",
        "-Windowed",
        "-Unattended",
        "-NoSplash",
        "-NoSound",
        "-UTF8Output"
    )

    # UnrealEditor.exe is a Windows GUI subsystem executable; Start-Process -Wait ensures
    # PowerShell actually waits for the Lumen capture run to finish before inspecting PNGs.
    $capProc = Start-Process -FilePath $ue5.EditorGui -ArgumentList $capArgs -Wait -PassThru
    $capExit = if ($null -ne $capProc) { $capProc.ExitCode } else { 1 }
    if ($capExit -ne 0) {
        Write-ErrMsg "Capture run exited with code $capExit. Check Saved\Logs\Xingfuli404Demo.log for details."
        exit $capExit
    }

    $shots = @(Get-ChildItem -LiteralPath $ShotsDir -Filter "*.png" -ErrorAction SilentlyContinue)
    if ($shots.Count -gt 0) {
        Write-Ok ("Captured {0} Lumen screenshots in {1}:" -f $shots.Count, $ShotsDir)
        foreach ($s in $shots) {
            Write-Host ("  - {0} ({1:N1} KB)" -f $s.FullName, ($s.Length / 1KB)) -ForegroundColor Green
        }
    } else {
        Write-WarnMsg "Capture command finished, but no PNG files were found in $ShotsDir yet. Check Saved\Screenshots\WindowsEditor."
    }
}

# Step 3: Optional Standalone Game Launch (-Play) or Interactive Editor Launch (-Launch)
if ($Play) {
    Write-Info "Launching standalone Xingfuli 404 game window ($PlayMap, saved display mode, Esc pauses cleanly)..."
    $env:PT_DEMO_MODE = ""
    # Skip synchronous UBT -Mode=ValidatePlatforms AutoSDK probe (~2.25s stall on every -Play boot;
    # verified in TargetPlatformManagerModule.cpp:55,224). Pure Blueprint -game never compiles C++.
    [System.Environment]::SetEnvironmentVariable("UE_SKIP_UBT_SDK_SETUP", "1", "Process")
    $playArgs = @(
        "`"$UProjectPath`"",
        $PlayMap,
        "-game",
        # Editor -game otherwise scans every uncooked package synchronously
        # after the startup movie closes and before it presents the first frame.
        "-ini:Engine:[AssetRegistry]:EditorGameScansAR=Async",
        # Verified UE 5.9 TraceAuxiliary.cpp flags: avoid spawning UnrealTraceServer.exe daemon,
        # trace worker thread, and 32 MiB trace tail buffer on every player launch.
        # Note: -NoLoadStartupPackages is intentionally NOT used because uncooked Editor -game relies
        # on [Engine.StartupPackages] for core engine fallback materials/Slate fonts at frame 0.
        "-notraceserver",
        "-notracethreading",
        "-traceautostart=false",
        "-NoLiveCoding",
        "`"-LocalDataCachePath=$ActiveDdcPath`""
    )
    if ($PlaySeconds -gt 0) {
        # 无头冒烟：离屏渲染 + 无人值守，避免真实窗口在无交互桌面会话里卡在引擎初始化
        $smokeArgs = $playArgs + @("-Windowed", "-ResX=1280", "-ResY=720", "-RenderOffScreen", "-unattended", "-nosplash")
        Write-Info "Timed smoke run: $PlayMap for $PlaySeconds s (-RenderOffScreen -unattended; whole process tree is killed afterwards)..."
        $playProc = Start-Process -FilePath $ue5.EditorGui -ArgumentList $smokeArgs -PassThru
        Start-Sleep -Seconds $PlaySeconds
        $stillRunning = -not $playProc.HasExited
        if ($stillRunning) {
            Write-WarnMsg "Smoke process still running after $PlaySeconds s -> killing process tree of PID $($playProc.Id)."
            & taskkill /PID $playProc.Id /T /F | Out-Null
        } else {
            Write-Ok "Smoke process exited by itself (exit code $($playProc.ExitCode)) within $PlaySeconds s."
        }
        Write-Ok "Timed smoke run finished -> $PlayMap (killed=$stillRunning). Game log: $(Split-Path -Parent $UProjectPath)\Saved\Logs\Xingfuli404Demo.log"
    } else {
        Start-Process -FilePath $ue5.EditorGui -ArgumentList $playArgs
        Write-Ok "Standalone game launched -> $PlayMap (UE-LocalDataCachePath=$ActiveDdcPath)."
    }
} elseif ($Launch) {
    Write-Info "Launching UnrealEditor into /Game/Maps/L_MainMenu (press Alt+P or Play; use P to pause in PIE)..."
    $env:PT_DEMO_MODE = ""
    Start-Process -FilePath $ue5.EditorGui -ArgumentList @(
        "`"$UProjectPath`"",
        "/Game/Maps/L_MainMenu",
        "`"-LocalDataCachePath=$ActiveDdcPath`""
    )
    Write-Ok "UnrealEditor launched (UE-LocalDataCachePath=$ActiveDdcPath)."
} elseif (-not $Capture -and -not $CaptureOnly) {
    Write-Host ""
    Write-Ok "Incremental assembly complete! Run '.\run_build_demo.ps1 -Play' for one-click standalone game, or '-SkipBuild -Launch' for Unreal Editor."
}
