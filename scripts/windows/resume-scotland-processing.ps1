<#
.SYNOPSIS
  JAMES BOND — Resume Sequential Scotland BBox Processing (5 bands)
  Calls existing /pipeline/process-region-sequential.sh inside Docker Desktop (WSL 2)
  using processing\scotland\manifests\source_catalogue.json as the source of truth.
#>

param(
  [string]$InDir = "$PWD\data\in",
  [string]$OutDir = "$PWD\data\out",
  [string]$Version = "v1",
  [int]$MinRamMb = 2048,
  [int]$MinDiskGb = 12,
  [switch]$ForceRerun
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI not found. Install Docker Desktop with WSL 2 backend first."
}

$projRoot = (Resolve-Path ".").Path
$catPath = Join-Path $projRoot "processing\scotland\manifests\source_catalogue.json"
if (-not (Test-Path $catPath)) {
  throw "Missing $catPath. Run: npx tsx scripts/geography/geofabrik-catalogue.ts --write"
}

$cat = Get-Content $catPath -Raw | ConvertFrom-Json
New-Item -ItemType Directory -Force -Path $InDir, $OutDir | Out-Null
$mountIn = (Resolve-Path $InDir).Path
$mountOut = (Resolve-Path $OutDir).Path
$pbfPath = Join-Path $mountIn "scotland-latest.osm.pbf"

if (-not (Test-Path $pbfPath)) {
  throw "Missing $pbfPath. Download from $($cat.authoritativePbf.url) and verify MD5 before running."
}

$forceVal = if ($ForceRerun) { "1" } else { "0" }
Write-Host "Running $($cat.bboxJobPlan.Count) Scotland sequential bbox band(s)..." -ForegroundColor Cyan

foreach ($band in $cat.bboxJobPlan) {
  $cpFile = Join-Path $mountOut "processing\scotland\checkpoints\$($band.jobId).checkpoint.json"
  if (-not $ForceRerun -and (Test-Path $cpFile)) {
    $cp = Get-Content $cpFile -Raw | ConvertFrom-Json
    if ($cp.status -eq "completed") {
      Write-Host "SKIP: $($band.jobId) already completed." -ForegroundColor Green
      continue
    }
  }
  Write-Host "`n>>> [$($band.jobId)] $($band.label) ($($band.bbox))" -ForegroundColor Yellow
  docker run --rm `
    --entrypoint /pipeline/process-region-sequential.sh `
    -v "${mountIn}:/data/in:ro" `
    -v "${mountOut}:/data/out" `
    -e "MIN_RAM_MB=$MinRamMb" `
    -e "MIN_DISK_GB=$MinDiskGb" `
    -e "FORCE_RERUN=$forceVal" `
    atlas-geo scotland-bbox $band.jobId $band.bbox /data/in/scotland-latest.osm.pbf /data/out/processing $Version

  if ($LASTEXITCODE -ne 0) {
    Write-Warning "Scotland band '$($band.jobId)' failed (exit $LASTEXITCODE). Re-run to resume."
    exit $LASTEXITCODE
  }
}

Write-Host "`nScotland batch finished. Checkpoints: $mountOut\processing\scotland\checkpoints" -ForegroundColor Green
