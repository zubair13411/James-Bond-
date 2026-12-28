<#
.SYNOPSIS
  JAMES BOND — Rutland Small-Region Pilot Runner (Windows Docker Desktop + WSL 2)
  Validates disk, RAM, Docker image build, and executes ONLY the smallest England
  county extract (`rutland`), capturing logs, peak RSS, and a truthful report.
#>

param(
  [string]$OutDir = "$PWD\data\out",
  [string]$Version = "v1",
  [int]$MinRamMb = 2048,
  [int]$MinDiskGb = 10,
  [switch]$SkipBuild,
  [switch]$ForceRerun
)

$ErrorActionPreference = "Stop"

Write-Host "=== JAMES BOND — Rutland Pilot Runner ===" -ForegroundColor Cyan

# 1. Verify Docker daemon
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI not found. Install Docker Desktop with WSL 2 backend first."
}
docker info --format "{{.ServerVersion}}" | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Docker daemon is not running. Start Docker Desktop and wait until it reports healthy."
}

# 2. Verify canonical project root & free space
$projRoot = (Resolve-Path ".").Path
$cataloguePath = Join-Path $projRoot "processing\england\manifests\regional_catalogue.json"
if (-not (Test-Path $cataloguePath)) {
  throw "Missing $cataloguePath. Run: npx tsx scripts/geography/geofabrik-catalogue.ts --write"
}

$driveLetter = (Split-Path -Qualifier $projRoot).TrimEnd(':')
$drive = Get-PSDrive -Name $driveLetter -PSProvider FileSystem
$freeGb = [math]::Round($drive.Free / 1GB, 2)
Write-Host ("Drive {0}: free space = {1} GB (minimum required = {2} GB)" -f $driveLetter, $freeGb, $MinDiskGb)
if ($freeGb -lt $MinDiskGb) {
  throw "Insufficient free disk space on ${driveLetter}: ($freeGb GB < $MinDiskGb GB)."
}

# 3. Build existing geography processing image
if (-not $SkipBuild) {
  Write-Host "Building Docker image 'atlas-geo' from docker\geography\Dockerfile..." -ForegroundColor Yellow
  docker build -t atlas-geo -f docker/geography/Dockerfile .
  if ($LASTEXITCODE -ne 0) {
    throw "Docker build failed (exit $LASTEXITCODE)."
  }
}

# 4. Run ONLY the Rutland pilot via existing run-england-batch.ps1
$batchArgs = @{
  Region    = "rutland"
  Version   = $Version
  OutDir    = $OutDir
  MinRamMb  = $MinRamMb
  MinDiskGb = $MinDiskGb
}
if ($ForceRerun) { $batchArgs["ForceRerun"] = $true }

& "$projRoot\scripts\geography\run-england-batch.ps1" @batchArgs
$exitCode = $LASTEXITCODE

# 5. Summarize checkpoint truthfully
$cpFile = Join-Path $OutDir "processing\england\checkpoints\rutland.checkpoint.json"
$reportOut = Join-Path $OutDir "processing\england\rutland_pilot_report.json"

if (Test-Path $cpFile) {
  $cp = Get-Content $cpFile -Raw | ConvertFrom-Json
  $summary = [ordered]@{
    gameTitle       = "JAMES BOND"
    pilotRegion     = "rutland"
    executedAt      = (Get-Date).ToUniversalTime().ToString("o")
    exitCode        = $exitCode
    status          = $cp.status
    inputByteSize   = $cp.inputByteSize
    sourceMd5       = $cp.sourceMd5
    peakMemoryMb    = $cp.peakMemoryMb
    chunkCount      = $cp.chunkCount
    featureCounts   = $cp.featureCounts
    failureDetails  = $cp.failureDetails
    checkpointPath  = $cpFile
    note            = "Actual peakMemoryMb from Rutland pilot should be reviewed before running all 47 England regions."
  }
  $summary | ConvertTo-Json -Depth 6 | Set-Content -Path $reportOut -Encoding UTF8
  Write-Host "`nRutland Pilot Report written to: $reportOut" -ForegroundColor Green
  Write-Host ($summary | ConvertTo-Json -Depth 4)
} else {
  Write-Warning "No checkpoint file found at $cpFile. Check logs under $OutDir\processing\england\logs\rutland.log"
}

exit $exitCode
