<#
.SYNOPSIS
  JAMES BOND — Windows Environment Pre-Flight Check (Phase 02.3)
  Safely inspects Windows edition/build, PowerShell, WSL 2, Linux distros,
  Docker CLI/daemon/memory, physical RAM, C: free space, CPU arch, and repo paths.
#>

$ErrorActionPreference = "Continue"

Write-Host "=== JAMES BOND — Windows Processing Environment Check ===" -ForegroundColor Cyan

# 1. OS & PowerShell
try {
  $os = Get-CimInstance Win32_OperatingSystem
  Write-Host ("OS Caption   : {0}" -f $os.Caption)
  Write-Host ("OS Version   : {0} (Build {1})" -f $os.Version, $os.BuildNumber)
  Write-Host ("CPU Arch     : {0}" -f $env:PROCESSOR_ARCHITECTURE)
  $totalRamGb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)
  $freeRamGb  = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
  Write-Host ("Physical RAM : {0} GB total / {1} GB free" -f $totalRamGb, $freeRamGb)
} catch {
  Write-Warning "Could not query Win32_OperatingSystem: $_"
}
Write-Host ("PowerShell   : {0}" -f $PSVersionTable.PSVersion)

# 2. Disk Space (C: and project drive)
$projDrive = (Split-Path -Qualifier (Resolve-Path ".").Path).TrimEnd(':')
foreach ($dName in (@("C", $projDrive) | Select-Object -Unique)) {
  $drive = Get-PSDrive -Name $dName -PSProvider FileSystem -ErrorAction SilentlyContinue
  if ($drive) {
    $freeGb = [math]::Round($drive.Free / 1GB, 2)
    $usedGb = [math]::Round($drive.Used / 1GB, 2)
    Write-Host ("Drive {0}:     : {1} GB free / {2} GB used" -f $dName, $freeGb, $usedGb)
  }
}

# 3. WSL
$wslCmd = Get-Command wsl -ErrorAction SilentlyContinue
if ($wslCmd) {
  Write-Host "`n--- WSL Status ---" -ForegroundColor Yellow
  try { wsl --status } catch { Write-Warning "wsl --status failed: $_" }
  Write-Host "--- WSL Distributions ---" -ForegroundColor Yellow
  try { wsl -l -v } catch { Write-Warning "wsl -l -v failed: $_" }
} else {
  Write-Warning "WSL command not found. Run in Admin PowerShell: wsl --install"
}

# 4. Docker
$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if ($dockerCmd) {
  Write-Host "`n--- Docker ---" -ForegroundColor Yellow
  docker --version
  $dInfo = docker info --format "Server={{.ServerVersion}} MemBytes={{.MemTotal}} CPUs={{.NCPU}} OSType={{.OSType}}" 2>&1
  if ($LASTEXITCODE -eq 0) {
    Write-Host $dInfo -ForegroundColor Green
  } else {
    Write-Warning "Docker daemon is not reachable yet: $dInfo"
  }
} else {
  Write-Warning "Docker CLI not found. Install Docker Desktop from https://www.docker.com/products/docker-desktop/"
}

# 5. Required Project Paths
Write-Host "`n--- Required Project Paths ---" -ForegroundColor Yellow
$required = @(
  "docker\geography\Dockerfile",
  "scripts\geography\process-region-sequential.sh",
  "scripts\geography\run-england-batch.ps1",
  "scripts\geography\geofabrik-catalogue.ts",
  "processing\england\manifests\regional_catalogue.json",
  "processing\scotland\manifests\source_catalogue.json",
  "wrangler.local.toml"
)
foreach ($p in $required) {
  $exists = Test-Path $p
  $status = if ($exists) { "OK" } else { "MISSING" }
  Write-Host ("  [{0}] {1}" -f $status, $p)
}
Write-Host "`nCheck complete. Note: AI Studio cannot execute this check on your local PC." -ForegroundColor Cyan
