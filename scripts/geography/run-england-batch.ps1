<#
.SYNOPSIS
  Project Atlas Phase 02.2 — Windows-First Sequential Regional Runner (Docker Desktop + WSL 2)
  Processes ONE Geofabrik England regional extract at a time with checkpoint/resume support.

.EXAMPLE
  # Pilot on smallest English county (Rutland, ~1.9 MB)
  .\scripts\geography\run-england-batch.ps1 -Region "rutland"

.EXAMPLE
  # Resume full England sequential batch from regional_catalogue.json (skips completed regions)
  .\scripts\geography\run-england-batch.ps1 -All
#>

param(
  [string]$Region = "",
  [switch]$All,
  [string]$Version = "v1",
  [string]$OutDir = "$PWD\data\out",
  [int]$MinRamMb = 2048,
  [int]$MinDiskGb = 10,
  [switch]$ForceRerun
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI not found. Install Docker Desktop for Windows with WSL 2 backend first."
}

$cataloguePath = Join-Path $PWD "processing\england\manifests\regional_catalogue.json"
if (-not (Test-Path $cataloguePath)) {
  throw "Missing regional catalogue: $cataloguePath. Run: npx tsx scripts/geography/geofabrik-catalogue.ts --write"
}

$catalogue = Get-Content $cataloguePath -Raw | ConvertFrom-Json
if ($Region) {
  $targets = @($catalogue.regions | Where-Object { $_.slug -eq $Region.ToLower() })
  if ($targets.Count -eq 0) {
    throw "Region slug '$Region' not found in regional_catalogue.json."
  }
} elseif ($All) {
  $targets = @($catalogue.regions)
} else {
  throw "Specify -Region <slug> (e.g. -Region rutland) or -All."
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$mountOut = (Resolve-Path $OutDir).Path
$forceVal = if ($ForceRerun) { "1" } else { "0" }

Write-Host "Running $($targets.Count) England regional job(s) sequentially (concurrency = 1)..." -ForegroundColor Cyan
foreach ($entry in $targets) {
  Write-Host "`n>>> [$($entry.slug)] ($($entry.reportedSizeText)) $($entry.downloadUrl)" -ForegroundColor Yellow
  docker run --rm `
    --entrypoint /pipeline/process-region-sequential.sh `
    -v "${mountOut}:/data/out" `
    -e "MIN_RAM_MB=$MinRamMb" `
    -e "MIN_DISK_GB=$MinDiskGb" `
    -e "FORCE_RERUN=$forceVal" `
    atlas-geo england-region $entry.slug $entry.downloadUrl /data/out/processing $Version

  if ($LASTEXITCODE -ne 0) {
    Write-Warning "Job '$($entry.slug)' failed (exit $LASTEXITCODE). Re-run this script to resume from checkpoint."
    exit $LASTEXITCODE
  }
}

Write-Host "`nBatch finished. Inspect checkpoints under: $mountOut\processing\england\checkpoints" -ForegroundColor Green
