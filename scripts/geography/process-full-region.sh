#!/usr/bin/env bash
# Project Atlas — Full-Country Geofabrik PBF -> Canonical GeoJSONSeq -> PMTiles v3 -> Chunk Index
# Run inside docker/geography/Dockerfile with sufficient RAM/disk (recommended >=16GB RAM, >=40GB SSD).
#
# Usage:
#   ./scripts/geography/process-full-region.sh england /data/in/england-261226.osm.pbf /data/out v1
#   ./scripts/geography/process-full-region.sh scotland /data/in/scotland-261226.osm.pbf /data/out v1

set -euo pipefail

REGION="${1:?Region required: england | scotland}"
INPUT_PBF="${2:?Input .osm.pbf path required}"
OUT_ROOT="${3:-/data/out}"
VERSION="${4:-v1}"
EMIT_CHUNKS="${EMIT_CHUNKS:-0}"
EMIT_RUNTIME_CHUNKS="${EMIT_RUNTIME_CHUNKS:-1}"
MAX_OPEN_FILES="${MAX_OPEN_FILES:-64}"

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
tippecanoe --version 2>&1 | head -n 1
pmtiles version 2>&1 | head -n 1
node --version

echo "=== [1/6] Validating PBF metadata & checksums ==="
osmium fileinfo -e "$INPUT_PBF" > "${MANIFEST_DIR}/source_fileinfo.txt"
OSM_TIMESTAMP="$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$INPUT_PBF" 2>/dev/null || true)"
md5sum "$INPUT_PBF" > "${MANIFEST_DIR}/source.md5"
sha256sum "$INPUT_PBF" > "${MANIFEST_DIR}/source.sha256"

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

echo "=== [6/6] Running streaming chunk index, counts & validation report ==="
CHUNK_ARGS=(
  --region "$REGION"
  --input "${CANON_DIR}/${REGION}-canonical.geojsonseq"
  --out "${OUT_ROOT}/${REGION}"
  --version "$VERSION"
  --pmtiles "$PMTILES_OUT"
  --max-open-files "$MAX_OPEN_FILES"
)
if [[ -n "$OSM_TIMESTAMP" ]]; then
  CHUNK_ARGS+=(--osm-timestamp "$OSM_TIMESTAMP")
fi
if [[ "$EMIT_CHUNKS" == "1" ]]; then
  CHUNK_ARGS+=(--emit-chunks)
fi
if [[ "$EMIT_RUNTIME_CHUNKS" == "1" ]]; then
  CHUNK_ARGS+=(--emit-runtime-chunks --coverage-complete)
fi

if command -v tsx >/dev/null 2>&1 && [[ -f "${SCRIPT_DIR}/build-gameplay-chunks.ts" ]]; then
  tsx "${SCRIPT_DIR}/build-gameplay-chunks.ts" "${CHUNK_ARGS[@]}"
  if [[ -f "${SCRIPT_DIR}/validate-pmtiles.ts" ]]; then
    tsx "${SCRIPT_DIR}/validate-pmtiles.ts" "$PMTILES_OUT" > "${MANIFEST_DIR}/pmtiles_header_validation.json"
  fi
  if [[ "$EMIT_RUNTIME_CHUNKS" == "1" && -f "${SCRIPT_DIR}/build-world-release-manifest.ts" ]]; then
    tsx "${SCRIPT_DIR}/build-world-release-manifest.ts" --out "$OUT_ROOT" --version "$VERSION"
  fi
else
  echo "WARNING: tsx or build-gameplay-chunks.ts not found in ${SCRIPT_DIR}; skipping JS chunk index."
fi

END_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "COMPLETE ${END_TS}: ${PMTILES_OUT}"
