<#
.SYNOPSIS
    Non-admin local preflight check for Customizable Document OCR Platform (MVP).
.DESCRIPTION
    Inspects host RAM/disk budget, Windows virtualization/WSL2 readiness, Docker
    Desktop engine status (timeout-guarded), required local ports (1433, 3000,
    5000, 8001, 8080), dev runtimes, secret/config hygiene, and Visual C++
    Redistributable 2015-2022 x64 DLL versions. Never modifies OS settings or
    installs software.
#>
[CmdletBinding()]
param(
    [string]$ProjectRoot = "",
    [int]$DockerTimeoutSeconds = 8
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Continue"

if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    $scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    $ProjectRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
}

$script:PassCount = 0
$script:WarnCount = 0
$script:FailCount = 0

function Write-Check {
    param(
        [ValidateSet("PASS", "WARN", "FAIL")]
        [string]$Status,
        [string]$Category,
        [string]$Message,
        [string]$Action = ""
    )
    switch ($Status) {
        "PASS" { $script:PassCount++; $color = "Green" }
        "WARN" { $script:WarnCount++; $color = "Yellow" }
        "FAIL" { $script:FailCount++; $color = "Red" }
    }
    Write-Host ("[{0}] [{1}] {2}" -f $Status, $Category, $Message) -ForegroundColor $color
    if ($Action) {
        Write-Host ("       -> {0}" -f $Action) -ForegroundColor Gray
    }
}

function Invoke-ExternalWithTimeout {
    param(
        [string]$FilePath,
        [string[]]$ArgumentList,
        [int]$TimeoutSeconds = 8
    )
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.Arguments = ($ArgumentList -join " ")
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    try {
        [void]$proc.Start()
        $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
        $stderrTask = $proc.StandardError.ReadToEndAsync()
        $exited = $proc.WaitForExit($TimeoutSeconds * 1000)
        if (-not $exited) {
            try { $proc.Kill() } catch {}
            return [pscustomobject]@{
                TimedOut = $true
                ExitCode = -1
                StdOut   = ""
                StdErr   = "Timed out after ${TimeoutSeconds}s"
            }
        }
        return [pscustomobject]@{
            TimedOut = $false
            ExitCode = $proc.ExitCode
            StdOut   = $stdoutTask.GetAwaiter().GetResult().Trim()
            StdErr   = $stderrTask.GetAwaiter().GetResult().Trim()
        }
    }
    catch {
        return [pscustomobject]@{
            TimedOut = $false
            ExitCode = -1
            StdOut   = ""
            StdErr   = $_.Exception.Message
        }
    }
    finally {
        $proc.Dispose()
    }
}

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " Doc-OCR Local Dev Preflight Check (Non-Admin / Read-Only)" -ForegroundColor Cyan
Write-Host " Project Root: $ProjectRoot" -ForegroundColor Cyan
Write-Host " Timestamp   : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# ------------------------------------------------------------------------------
# 1. Host RAM & Disk Budget
# ------------------------------------------------------------------------------
$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
if ($os) {
    $totalRamGb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)
    $freeRamGb  = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
    if ($freeRamGb -ge 4.5) {
        Write-Check "PASS" "RAM" "Free RAM: ${freeRamGb} GB / ${totalRamGb} GB total (meets >= 4.5 GB guardrail for SQL 1.5 GB + Local AI)."
    }
    elseif ($freeRamGb -ge 2.5) {
        Write-Check "WARN" "RAM" "Free RAM: ${freeRamGb} GB / ${totalRamGb} GB total (tight for running SQL Server + llama-server 3.4 GB together)." `
            "Close heavy apps before running Local AI, keep SQL max server memory = 1536 MB, and enable 60s llama-server idle unload."
    }
    else {
        Write-Check "FAIL" "RAM" "Free RAM: ${freeRamGb} GB / ${totalRamGb} GB total (below 2.5 GB minimum to boot Docker SQL Server cleanly)." `
            "Free up host memory before starting Docker SQL Server or Local AI."
    }
} else {
    Write-Check "WARN" "RAM" "Unable to query Win32_OperatingSystem memory counters."
}

$driveLetter = (Split-Path -Qualifier $ProjectRoot).TrimEnd(":")
$drive = Get-PSDrive -Name $driveLetter -ErrorAction SilentlyContinue
if ($drive) {
    $freeDiskGb = [math]::Round($drive.Free / 1GB, 2)
    if ($freeDiskGb -ge 15) {
        Write-Check "PASS" "Disk" "Drive ${driveLetter}: free space ${freeDiskGb} GB (recommended >= 15 GB for SQL image + GGUF model + uploads)."
    }
    elseif ($freeDiskGb -ge 5) {
        Write-Check "WARN" "Disk" "Drive ${driveLetter}: free space ${freeDiskGb} GB (tight for Docker images + runtime storage)." `
            "Ensure at least 15 GB free before pulling SQL Server + .NET SDK images."
    }
    else {
        Write-Check "FAIL" "Disk" "Drive ${driveLetter}: free space ${freeDiskGb} GB (< 5 GB minimum)." `
            "Free up disk space on ${driveLetter}: before pulling container images."
    }
}

# ------------------------------------------------------------------------------
# 2. Windows Virtualization / WSL2 & Docker Desktop Daemon
# ------------------------------------------------------------------------------
$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCmd) {
    Write-Check "FAIL" "Docker" "Docker CLI not found in PATH." `
        "Install Docker Desktop for Windows and enable WSL2 backend."
} else {
    $verRes = Invoke-ExternalWithTimeout -FilePath $dockerCmd.Source -ArgumentList @("--version") -TimeoutSeconds 5
    $cmpRes = Invoke-ExternalWithTimeout -FilePath $dockerCmd.Source -ArgumentList @("compose", "version") -TimeoutSeconds 5
    Write-Check "PASS" "DockerCLI" "$($verRes.StdOut) | $($cmpRes.StdOut)"

    # Check Windows Virtual Machine Platform & WSL features (read-only)
    $vmp = Get-CimInstance Win32_OptionalFeature -Filter "Name='VirtualMachinePlatform'" -ErrorAction SilentlyContinue
    $wslFeature = Get-CimInstance Win32_OptionalFeature -Filter "Name='Microsoft-Windows-Subsystem-Linux'" -ErrorAction SilentlyContinue
    $vmpEnabled = ($vmp -and $vmp.InstallState -eq 1)
    $wslEnabled = ($wslFeature -and $wslFeature.InstallState -eq 1)

    if (-not $vmpEnabled) {
        Write-Check "FAIL" "Virtualization" "Windows Optional Feature 'VirtualMachinePlatform' is DISABLED (InstallState=$($vmp.InstallState)). Docker Desktop Linux/WSL2 engine cannot start." `
            "User (Run as Administrator): run 'wsl --install --no-distribution' (or enable 'Virtual Machine Platform' + 'Windows Subsystem for Linux' in Turn Windows features on or off), then REBOOT Windows and start Docker Desktop."
    }
    elseif (-not $wslEnabled) {
        Write-Check "WARN" "Virtualization" "Windows Optional Feature 'Microsoft-Windows-Subsystem-Linux' is not enabled (InstallState=$($wslFeature.InstallState))." `
            "User (Run as Administrator): run 'wsl --install --no-distribution' and reboot if Docker Desktop uses WSL2."
    }
    else {
        Write-Check "PASS" "Virtualization" "VirtualMachinePlatform and Microsoft-Windows-Subsystem-Linux features are enabled."
    }

    # Check Docker Desktop status & daemon reachability with timeout guard
    $ddStatus = Invoke-ExternalWithTimeout -FilePath $dockerCmd.Source -ArgumentList @("desktop", "status") -TimeoutSeconds 5
    $infoRes  = Invoke-ExternalWithTimeout -FilePath $dockerCmd.Source -ArgumentList @("info", "--format", "{{.ServerVersion}}|{{.OSType}}|{{.MemTotal}}") -TimeoutSeconds $DockerTimeoutSeconds
    if (-not $infoRes.TimedOut -and $infoRes.ExitCode -eq 0 -and $infoRes.StdOut) {
        $parts = $infoRes.StdOut -split "\|"
        $engineMemGb = if ($parts.Count -ge 3 -and [double]$parts[2] -gt 0) { [math]::Round([double]$parts[2] / 1GB, 2) } else { "n/a" }
        Write-Check "PASS" "DockerDaemon" "Docker Engine reachable: server=$($parts[0]), os=$($parts[1]), engineMem=${engineMemGb} GB."
    }
    else {
        $statusHint = if ($ddStatus.StdOut) { ($ddStatus.StdOut -replace "\r?\n", "; ") } else { "unknown" }
        $errDetail  = if ($infoRes.TimedOut) { "daemon probe timed out (${DockerTimeoutSeconds}s)" } else { $infoRes.StdErr }
        Write-Check "FAIL" "DockerDaemon" "Docker Engine is NOT reachable ($errDetail; desktop status: $statusHint)." `
            "Start Docker Desktop after enabling Virtual Machine Platform/WSL2 (and rebooting if just enabled), then re-run this script."
    }
}

# ------------------------------------------------------------------------------
# 3. Required Local Ports Check (1433, 3000, 5000, 8001, 8080)
# ------------------------------------------------------------------------------
$requiredPorts = @(
    @{ Port = 1433; Service = "SQL Server (Docker)" },
    @{ Port = 3000; Service = "Next.js Web UI" },
    @{ Port = 5000; Service = ".NET 10 Core API" },
    @{ Port = 8001; Service = "Local OCR Worker (openthaiocr 2.2.1)" },
    @{ Port = 8080; Service = "Local LLM Server (llama-server)" }
)

foreach ($item in $requiredPorts) {
    $listeners = Get-NetTCPConnection -LocalPort $item.Port -State Listen -ErrorAction SilentlyContinue
    if ($listeners) {
        $pids = ($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
        $procDesc = ($pids | ForEach-Object {
            $p = Get-Process -Id $_ -ErrorAction SilentlyContinue
            if ($p) { "$($p.ProcessName)(PID=$_)" } else { "PID=$_" }
        }) -join ", "
        Write-Check "WARN" "Port:$($item.Port)" "Port $($item.Port) ($($item.Service)) is IN USE by: $procDesc." `
            "Verify this is the expected doc-ocr service or override the port in .env."
    }
    else {
        Write-Check "PASS" "Port:$($item.Port)" "Port $($item.Port) ($($item.Service)) is FREE."
    }
}

# ------------------------------------------------------------------------------
# 4. VC++ Redistributable 2015-2022 x64 Check (msvcp140.dll & vcruntime140_1.dll)
# ------------------------------------------------------------------------------
$msvcpPath = Join-Path $env:SystemRoot "System32\msvcp140.dll"
$vcr1Path  = Join-Path $env:SystemRoot "System32\vcruntime140_1.dll"
$minVcVer  = [version]"14.40.0.0"

$msvcpOk = $false
$msvcpVerStr = "missing"
if (Test-Path $msvcpPath) {
    $rawVer = (Get-Item $msvcpPath).VersionInfo.FileVersion
    if ($rawVer -match "(\d+\.\d+\.\d+\.\d+)") {
        $msvcpVerStr = $Matches[1]
        $msvcpOk = ([version]$msvcpVerStr -ge $minVcVer)
    }
}
$vcr1Exists = Test-Path $vcr1Path
$vcr1VerStr = if ($vcr1Exists) { (Get-Item $vcr1Path).VersionInfo.FileVersion } else { "missing" }

if ($msvcpOk -and $vcr1Exists) {
    Write-Check "PASS" "VC++Redist" "msvcp140.dll ($msvcpVerStr) and vcruntime140_1.dll ($vcr1VerStr) meet >= $minVcVer."
}
else {
    Write-Check "WARN" "VC++Redist" "Outdated/missing VC++ 2015-2022 x64 runtime: msvcp140.dll=$msvcpVerStr (need >= 14.40), vcruntime140_1.dll=$vcr1VerStr. OpenVINO works, but ONNX Runtime crashes (0xC0000005) and some native libs fail." `
        "User manual install (Admin): winget install Microsoft.VCRedist.2015+.x64  OR download https://aka.ms/vs/17/release/vc_redist.x64.exe"
}

# ------------------------------------------------------------------------------
# 5. Host Runtimes (.NET 10 SDK, Node.js 24, Git)
# ------------------------------------------------------------------------------
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeVer = (& $nodeCmd.Source -v 2>&1) -join ""
    Write-Check "PASS" "Node.js" "Installed: $nodeVer ($($nodeCmd.Source))"
} else {
    Write-Check "WARN" "Node.js" "Node.js not found on host." "Install Node.js 24 LTS or use 'docker compose --profile web'."
}

$gitCmd = Get-Command git -ErrorAction SilentlyContinue
if ($gitCmd) {
    $gitVer = (& $gitCmd.Source --version 2>&1) -join ""
    Write-Check "PASS" "Git" "$gitVer"
} else {
    Write-Check "WARN" "Git" "Git not found in PATH."
}

$dotnetCmd = Get-Command dotnet -ErrorAction SilentlyContinue
if ($dotnetCmd) {
    $sdks = (& $dotnetCmd.Source --list-sdks 2>&1) -join "; "
    if ($sdks -match "\b10\.") {
        Write-Check "PASS" "DotNetSDK" ".NET 10 SDK found on host ($sdks)."
    } else {
        Write-Check "WARN" "DotNetSDK" "dotnet found, but .NET 10 SDK not listed ($sdks)." `
            "Install .NET 10 SDK on host (recommended for ManagedOnDemand llama-server) or use 'docker compose --profile dotnet-sdk'."
    }
} else {
    Write-Check "WARN" "DotNetSDK" ".NET 10 SDK is NOT installed on host." `
        "Install .NET 10 SDK on host before Phase 3 (needed for ManagedOnDemand llama-server), OR run API via 'docker compose --profile dotnet-sdk' with LOCAL_LLM_LIFECYCLE_MODE=External."
}

# ------------------------------------------------------------------------------
# 6. Project Config & Secret Hygiene
# ------------------------------------------------------------------------------
$envExamplePath = Join-Path $ProjectRoot ".env.example"
$envPath        = Join-Path $ProjectRoot ".env"
$gitignorePath  = Join-Path $ProjectRoot ".gitignore"

if ((Test-Path $envExamplePath) -and (Test-Path $gitignorePath)) {
    $giContent = Get-Content $gitignorePath -Raw
    if ($giContent -match "(?m)^\.env\s*$") {
        Write-Check "PASS" "ConfigHygiene" ".env.example and .gitignore present (.env is gitignored)."
    } else {
        Write-Check "FAIL" "ConfigHygiene" ".gitignore does not explicitly ignore '.env'." `
            "Add '.env' to $gitignorePath before creating local secrets."
    }
} else {
    Write-Check "FAIL" "ConfigHygiene" "Missing .env.example or .gitignore in $ProjectRoot."
}

if (Test-Path $envPath) {
    $envRaw = Get-Content $envPath -Raw
    if ($envRaw -match "CHANGE_ME_") {
        Write-Check "WARN" "LocalEnv" ".env exists but still contains a 'CHANGE_ME_' placeholder password." `
            "Replace MSSQL_SA_PASSWORD in .env with a local strong password before starting SQL Server."
    } else {
        Write-Check "PASS" "LocalEnv" ".env exists and placeholder check passed."
    }
} else {
    Write-Check "WARN" "LocalEnv" ".env not created yet (expected on fresh setup)." `
        "Copy .env.example to .env and set a local MSSQL_SA_PASSWORD before running 'docker compose up -d'."
}

# ------------------------------------------------------------------------------
# Summary
# ------------------------------------------------------------------------------
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host (" Summary: PASS={0}  WARN={1}  FAIL={2}" -f $script:PassCount, $script:WarnCount, $script:FailCount) -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

if ($script:FailCount -gt 0) {
    exit 1
}
exit 0
