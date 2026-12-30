#!/usr/bin/env bash
# Project Atlas — Full-Country Geofabrik PBF -> Canonical GeoJSONSeq -> PMTiles v3 -> Chunk Index
# Run inside docker/geography/Dockerfile with sufficient RAM/disk (recommended >=16GB RAM, >=40GB SSD).
#
# Usage:
#   ./scripts/geography/process-full-region.sh england /data/in/england-latest.osm.pbf /data/out v1 https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf
#   ./scripts/geography/process-full-region.sh scotland /data/in/scotland-latest.osm.pbf /data/out v1 https://download.geofabrik.de/europe/united-kingdom/scotland-latest.osm.pbf
#
# The exact official Geofabrik URL and live .md5 match verify source identity only.
# They do not prove complete geometric processing or feature retention. This script
# therefore leaves coverageComplete false until a separate boundary/feature
# reconciliation audit has been implemented and passed.

set -euo pipefail

REGION="${1:?Region required: england | scotland}"
INPUT_PBF="${2:?Input .osm.pbf path required}"
OUT_ROOT="${3:-/data/out}"
VERSION="${4:-v1}"
SOURCE_URL="${5:-${GEOFABRIK_SOURCE_URL:-}}"
EMIT_CHUNKS="${EMIT_CHUNKS:-0}"
EMIT_RUNTIME_CHUNKS="${EMIT_RUNTIME_CHUNKS:-1}"
MAX_OPEN_FILES="${MAX_OPEN_FILES:-64}"
EMIT_PMTILES="${EMIT_PMTILES:-0}"

if [[ "$EMIT_PMTILES" != "0" && "$EMIT_PMTILES" != "1" ]]; then
  echo "ERROR: EMIT_PMTILES must be 0 or 1." >&2
  exit 1
fi
if [[ "$EMIT_PMTILES" == "1" ]]; then
  if ! command -v tippecanoe >/dev/null 2>&1 || ! command -v pmtiles >/dev/null 2>&1; then
    echo "ERROR: PMTiles generation requested but tooling is not installed. Rebuild with --build-arg INSTALL_PMTILES_TOOLS=1." >&2
    exit 4
  fi
fi

if [[ "$REGION" != "england" && "$REGION" != "scotland" ]]; then
  echo "ERROR: Invalid region '$REGION'. Expected 'england' or 'scotland'." >&2
  exit 1
fi

if [[ ! -f "$INPUT_PBF" ]]; then
  echo "ERROR: Input PBF not found: $INPUT_PBF" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK_DIR="${OUT_ROOT}/${REGION}/work"
CANON_DIR="${OUT_ROOT}/${REGION}/canonical"
PMTILES_DIR="${OUT_ROOT}/${REGION}/pmtiles"
MANIFEST_DIR="${OUT_ROOT}/${REGION}/manifests"
mkdir -p "$WORK_DIR" "$CANON_DIR" "$PMTILES_DIR" "$MANIFEST_DIR"

LOG_FILE="${MANIFEST_DIR}/process.log"
exec > >(tee -a "$LOG_FILE") 2>&1

START_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "========================================================"
echo "Project Atlas Full-Region Pipeline — START ${START_TS}"
echo "Region: ${REGION} | Version: ${VERSION} | Input: ${INPUT_PBF}"
echo "========================================================"

echo "=== Tool Versions ==="
osmium --version | head -n 1
node --version
if [[ "$EMIT_PMTILES" == "1" ]]; then
  tippecanoe --version 2>&1 | head -n 1
  pmtiles version 2>&1 | head -n 1
else
  echo "PMTiles generation disabled (EMIT_PMTILES=0); OSM JSON gameplay chunks will still be built."
fi

echo "=== [1/6] Validating PBF metadata & checksums ==="
osmium fileinfo -e "$INPUT_PBF" > "${MANIFEST_DIR}/source_fileinfo.txt"
OSM_TIMESTAMP="$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$INPUT_PBF" 2>/dev/null || true)"
ACTUAL_MD5="$(md5sum "$INPUT_PBF" | awk '{print $1}' | tr '[:upper:]' '[:lower:]')"
SOURCE_SHA256="$(sha256sum "$INPUT_PBF" | awk '{print $1}')"
INPUT_BYTES="$(stat -c%s "$INPUT_PBF")"
printf '%s  %s\n' "$ACTUAL_MD5" "$INPUT_PBF" > "${MANIFEST_DIR}/source.md5"
printf '%s  %s\n' "$SOURCE_SHA256" "$INPUT_PBF" > "${MANIFEST_DIR}/source.sha256"

SOURCE_VERIFIED=0
EXPECTED_MD5=""
EXPECTED_SOURCE_URL=""
case "$REGION" in
  england)
    EXPECTED_SOURCE_URL="https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf"
    ;;
  scotland)
    EXPECTED_SOURCE_URL="https://download.geofabrik.de/europe/united-kingdom/scotland-latest.osm.pbf"
    ;;
esac

if [[ -n "$SOURCE_URL" ]]; then
  if [[ "$SOURCE_URL" != "$EXPECTED_SOURCE_URL" ]]; then
    echo "ERROR: Refusing non-canonical Geofabrik source URL for $REGION: $SOURCE_URL" >&2
    echo "Expected: $EXPECTED_SOURCE_URL" >&2
    exit 1
  fi
  EXPECTED_MD5="$(curl -fsSL "${SOURCE_URL}.md5" | awk '{print $1}' | tr '[:upper:]' '[:lower:]')"
  if [[ ! "$EXPECTED_MD5" =~ ^[a-f0-9]{32}$ ]]; then
    echo "ERROR: Could not retrieve a valid Geofabrik MD5 checksum from ${SOURCE_URL}.md5" >&2
    exit 1
  fi
  if [[ "$ACTUAL_MD5" != "$EXPECTED_MD5" ]]; then
    echo "ERROR: PBF MD5 mismatch. Expected $EXPECTED_MD5, got $ACTUAL_MD5." >&2
    exit 1
  fi
  SOURCE_VERIFIED=1
else
  echo "WARNING: No official Geofabrik source URL supplied; data may be processed locally but cannot be marked coverage-complete or staged for a country release."
fi

SOURCE_VERIFIED_JSON=false
if [[ "$SOURCE_VERIFIED" == "1" ]]; then SOURCE_VERIFIED_JSON=true; fi
OSM_TIMESTAMP_JSON=null
if [[ -n "$OSM_TIMESTAMP" ]]; then
  OSM_TIMESTAMP_JSON="\"$OSM_TIMESTAMP\""
fi
SOURCE_MD5_URL=""
if [[ -n "$SOURCE_URL" ]]; then SOURCE_MD5_URL="${SOURCE_URL}.md5"; fi
cat > "${MANIFEST_DIR}/source_verification.json" <<EOF
{
  "regionId": "$REGION",
  "sourceUrl": "$SOURCE_URL",
  "md5Url": "$SOURCE_MD5_URL",
  "expectedMd5": "$EXPECTED_MD5",
  "actualMd5": "$ACTUAL_MD5",
  "sha256": "$SOURCE_SHA256",
  "fileSizeBytes": $INPUT_BYTES,
  "osmTimestamp": $OSM_TIMESTAMP_JSON,
  "md5Verified": $SOURCE_VERIFIED_JSON,
  "verified": $SOURCE_VERIFIED_JSON,
  "verifiedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
node -e "JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))" "${MANIFEST_DIR}/source_verification.json"

echo "=== [2/6] Filtering canonical categories via streaming osmium ==="
osmium tags-filter "$INPUT_PBF" \
  w/highway \
  w/building \
  w/railway n/railway \
  w/waterway w/natural n/natural w/leisure w/landuse n/landuse \
  n/amenity w/amenity n/tourism w/tourism n/shop \
  n/place \
  -o "${WORK_DIR}/${REGION}-filtered.osm.pbf" --overwrite

echo "=== [3/6] Exporting streaming GeoJSONSeq (preserving OSM IDs & tags) ==="
osmium export "${WORK_DIR}/${REGION}-filtered.osm.pbf" \
  -f geojsonseq \
  -a id,type,version,timestamp \
  -o "${CANON_DIR}/${REGION}-canonical.geojsonseq" --overwrite

PMTILES_OUT=""
if [[ "$EMIT_PMTILES" == "1" ]]; then
  echo "=== [4/6] Building PMTiles v3 directly via Tippecanoe (zoom 4-15) ==="
  PMTILES_OUT="${PMTILES_DIR}/${REGION}-${VERSION}.pmtiles"
  tippecanoe \
    -o "$PMTILES_OUT" \
    --force \
    --read-parallel \
    --minimum-zoom=4 \
    --maximum-zoom=15 \
    --drop-densest-as-needed \
    --extend-zooms-if-still-dropping \
    --layer="${REGION}" \
    --attribution="© OpenStreetMap contributors" \
    "${CANON_DIR}/${REGION}-canonical.geojsonseq"

  echo "=== [5/6] Verifying PMTiles v3 archive ==="
  pmtiles verify "$PMTILES_OUT"
  pmtiles show "$PMTILES_OUT" > "${MANIFEST_DIR}/pmtiles_info.txt"
  sha256sum "$PMTILES_OUT" > "${MANIFEST_DIR}/pmtiles.sha256"
else
  echo "=== [4/6] PMTiles generation skipped ==="
  echo "=== [5/6] PMTiles archive validation skipped ==="
fi

echo "=== [6/6] Running streaming chunk index, counts & validation report ==="
CHUNK_ARGS=(
  --region "$REGION"
  --input "${CANON_DIR}/${REGION}-canonical.geojsonseq"
  --out "${OUT_ROOT}/${REGION}"
  --version "$VERSION"
  --max-open-files "$MAX_OPEN_FILES"
)
if [[ -n "$OSM_TIMESTAMP" ]]; then
  CHUNK_ARGS+=(--osm-timestamp "$OSM_TIMESTAMP")
fi
if [[ "$EMIT_PMTILES" == "1" ]]; then
  CHUNK_ARGS+=(--pmtiles "$PMTILES_OUT")
fi
if [[ "$EMIT_CHUNKS" == "1" ]]; then
  CHUNK_ARGS+=(--emit-chunks)
fi
if [[ "$EMIT_RUNTIME_CHUNKS" == "1" ]]; then
  CHUNK_ARGS+=(--emit-runtime-chunks)
  # A matching Geofabrik checksum proves source-file identity, not that every
  # country feature was retained and spatially assigned. Keep coverageComplete
  # false until an independent boundary/feature reconciliation audit passes.
  echo "Coverage state remains PARTIAL: source checksum is verified, but geometric coverage reconciliation is not implemented."
fi

if command -v tsx >/dev/null 2>&1 && [[ -f "${SCRIPT_DIR}/build-gameplay-chunks.ts" ]]; then
  tsx "${SCRIPT_DIR}/build-gameplay-chunks.ts" "${CHUNK_ARGS[@]}"
  if [[ "$EMIT_PMTILES" == "1" && -f "${SCRIPT_DIR}/validate-pmtiles.ts" ]]; then
    tsx "${SCRIPT_DIR}/validate-pmtiles.ts" "$PMTILES_OUT" > "${MANIFEST_DIR}/pmtiles_header_validation.json"
  fi
  if [[ "$EMIT_RUNTIME_CHUNKS" == "1" && -f "${SCRIPT_DIR}/build-world-release-manifest.ts" ]]; then
    tsx "${SCRIPT_DIR}/build-world-release-manifest.ts" --out "$OUT_ROOT" --version "$VERSION"
  fi
else
  echo "WARNING: tsx or build-gameplay-chunks.ts not found in ${SCRIPT_DIR}; skipping JS chunk index."
fi

END_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [[ "$EMIT_PMTILES" == "1" ]]; then
  echo "COMPLETE ${END_TS}: ${PMTILES_OUT} + runtime gameplay chunks"
else
  echo "COMPLETE ${END_TS}: runtime gameplay chunks (PMTiles omitted)"
fi
