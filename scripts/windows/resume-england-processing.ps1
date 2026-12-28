<#
.SYNOPSIS
  JAMES BOND — Resume Sequential England Regional Processing (47 extracts)
  Wraps existing scripts\geography\run-england-batch.ps1 with conservative RAM/disk defaults
  suited for 16 GB RAM / ~70 GB free C: drive Windows PCs.
#>

param(
  [string]$OutDir = "$PWD\data\out",
  [string]$Version = "v1",
  [int]$MinRamMb = 2048,
  [int]$MinDiskGb = 12,
  [string]$Region = "",
  [switch]$ForceRerun
)

$ErrorActionPreference = "Stop"

$projRoot = (Resolve-Path ".").Path
$driveLetter = (Split-Path -Qualifier $projRoot).TrimEnd(':')
$freeGb = [math]::Round((Get-PSDrive -Name $driveLetter -PSProvider FileSystem).Free / 1GB, 2)
if ($freeGb -lt $MinDiskGb) {
  throw "ABORT: Free space on ${driveLetter}: is $freeGb GB, below safe threshold $MinDiskGb GB."
}

$argsMap = @{
  Version   = $Version
  OutDir    = $OutDir
  MinRamMb  = $MinRamMb
  MinDiskGb = $MinDiskGb
}
if ($Region) {
  $argsMap["Region"] = $Region
} else {
  $argsMap["All"] = $true
}
if ($ForceRerun) { $argsMap["ForceRerun"] = $true }

& "$projRoot\scripts\geography\run-england-batch.ps1" @argsMap
exit $LASTEXITCODE
