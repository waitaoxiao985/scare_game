@echo off
setlocal
set "launcher=%~dp0ue5-demo\run_build_demo.ps1"
if /i "%~1"=="--check" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%launcher%" -VerifyOnly
    exit /b
)
if /i "%~1"=="--shipping" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%launcher%" -Play -Shipping
    if errorlevel 1 pause
    exit /b
)
rem DefaultEngine.ini (bSuppressMapWarnings=True, bEnableOnScreenDebugMessages=False) + GI ReceiveInit
rem DisableAllScreenMessages suppress top-left "Preparing ..." debug text cleanly across all launches.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%launcher%" -Play -PlayMap /Game/Maps/L_OpeningCinema
if errorlevel 1 pause
