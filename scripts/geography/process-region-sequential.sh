#!/usr/bin/env bash
# Project Atlas Phase 02.2 — Simplified Sequential Regional Processor
# Executes inside Docker Desktop (WSL 2 backend) with conservative concurrency = 1.
#
# Modes:
#   england-region <slug> <pbf-url> <out-root> <version>
#   scotland-bbox  <job-id> <west,south,east,north> <input-pbf> <out-root> <version>
#   shortbread-convert <input.mbtiles> <output.pmtiles>
#
# Environment flags:
#   MIN_RAM_MB   (default: 2048 for single regional extract; benchmarked per region)
#   MIN_DISK_GB  (default: 10)
#   EMIT_CHUNKS         (default: 1; preserves source NDJSON)
#   EMIT_RUNTIME_CHUNKS (default: 1; writes runtime WorldChunkData JSON)
#   MAX_OPEN_FILES      (default: 64; file-descriptor budget, not a chunk limit)
#   FORCE_RERUN  (default: 0 — skips completed jobs whose checksum matches)

set -euo pipefail

MODE="${1:?Mode required: england-region | scotland-bbox | shortbread-convert}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIN_RAM_MB="${MIN_RAM_MB:-2048}"
MIN_DISK_GB="${MIN_DISK_GB:-10}"
EMIT_CHUNKS="${EMIT_CHUNKS:-1}"
EMIT_RUNTIME_CHUNKS="${EMIT_RUNTIME_CHUNKS:-1}"
MAX_OPEN_FILES="${MAX_OPEN_FILES:-${MAX_CHUNKS:-64}}"
FORCE_RERUN="${FORCE_RERUN:-0}"

check_resources() {
  local target_dir="$1"
  mkdir -p "$target_dir"

  local avail_ram_mb
  avail_ram_mb="$(awk '/MemAvailable:/ {printf "%d", $2/1024}' /proc/meminfo 2>/dev/null || echo 0)"
  local docker_limit_mb=""
  if [[ -f /sys/fs/cgroup/memory.max ]]; then
    local raw_max
    raw_max="$(cat /sys/fs/cgroup/memory.max)"
    if [[ "$raw_max" != "max" && "$raw_max" =~ ^[0-9]+$ ]]; then
      docker_limit_mb="$(( raw_max / 1024 / 1024 ))"
    fi
  fi
  local free_disk_gb
  free_disk_gb="$(df -BG "$target_dir" | awk 'NR==2 {gsub("G",""); print $4}')"

  local effective_ram_mb="$avail_ram_mb"
  if [[ -n "$docker_limit_mb" && "$docker_limit_mb" -gt 0 && "$docker_limit_mb" -lt "$effective_ram_mb" ]]; then
    effective_ram_mb="$docker_limit_mb"
  fi

  echo "Resource check: hostAvail=${avail_ram_mb}MB dockerLimit=${docker_limit_mb:-unlimited} effective=${effective_ram_mb}MB freeDisk=${free_disk_gb}GB (minRam=${MIN_RAM_MB}MB minDisk=${MIN_DISK_GB}GB)"
  if [[ "$effective_ram_mb" -lt "$MIN_RAM_MB" ]]; then
    echo "ABORT: Effective RAM (${effective_ram_mb} MB) is below safe threshold (${MIN_RAM_MB} MB)." >&2
    exit 3
  fi
  if [[ "$free_disk_gb" -lt "$MIN_DISK_GB" ]]; then
    echo "ABORT: Free disk (${free_disk_gb} GB) is below safe threshold (${MIN_DISK_GB} GB)." >&2
    exit 3
  fi
}

measure_peak_mb() {
  local time_log="$1"
  if [[ -f "$time_log" ]]; then
    awk -F: '/Maximum resident set size/ {gsub(/[[:space:]]/,"",$2); printf "%d", $2/1024}' "$time_log" 2>/dev/null || echo "null"
  else
    echo "null"
  fi
}

write_checkpoint() {
  local out_root="$1" country="$2" job_id="$3" source_url="$4" version="$5" status="$6" md5="$7" input_bytes="$8" peak_mb="$9" report_path="${10}" fail_msg="${11}"
  node --input-type=module -e "
    import fs from 'node:fs';
    import path from 'node:path';
    const cpDir = path.join(process.argv[1], process.argv[2], 'checkpoints');
    fs.mkdirSync(cpDir, { recursive: true });
    const jobId = process.argv[3];
    const cpPath = path.join(cpDir, jobId + '.checkpoint.json');
    let attempts = 1;
    if (fs.existsSync(cpPath)) {
      try { attempts = (JSON.parse(fs.readFileSync(cpPath, 'utf8')).attempts || 0) + 1; } catch {}
    }
    let featureCounts = { roads: 0, buildings: 0, transport: 0, natural: 0, places: 0, settlements: 0, total: 0 };
    let chunkCount = 0;
    let outputFiles = [];
    const reportPath = process.argv[10];
    if (reportPath && fs.existsSync(reportPath)) {
      const r = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      featureCounts = {
        roads: r.counts.roads || 0,
        buildings: r.counts.buildings || 0,
        transport: r.counts.transport || 0,
        natural: r.counts.natural || 0,
        places: r.counts.places || 0,
        settlements: r.counts.settlements || 0,
        total: r.counts.totalProcessed || 0,
      };
      chunkCount = r.counts.chunkCount || 0;
    }
    const peakRaw = process.argv[9];
    const rec = {
      jobId,
      country: process.argv[2],
      sourceUrl: process.argv[4],
      sourceVersion: process.argv[5],
      sourceMd5: process.argv[7] || null,
      sourceSha256: null,
      inputByteSize: Number(process.argv[8]) || 0,
      status: process.argv[6],
      processedAt: new Date().toISOString(),
      toolVersions: { node: process.version },
      outputFiles,
      featureCounts,
      chunkCount,
      peakMemoryMb: peakRaw === 'null' || !peakRaw ? null : Number(peakRaw),
      failureDetails: process.argv[11] || null,
      attempts,
    };
    const tmp = cpPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(rec, null, 2));
    fs.renameSync(tmp, cpPath);
  " "$out_root" "$country" "$job_id" "$source_url" "$version" "$status" "$md5" "$input_bytes" "$peak_mb" "$report_path" "$fail_msg"
}

run_osmium_to_chunks() {
  local country="$1" job_id="$2" input_pbf="$3" job_dir="$4" version="$5"
  local tmp_pbf="${job_dir}/tmp/${job_id}-filtered.osm.pbf"
  local seq_file="${job_dir}/tmp/${job_id}-canonical.geojsonseq"
  local time_log="${job_dir}/tmp/${job_id}-time.log"
  local osm_timestamp
  osm_timestamp="$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$input_pbf" 2>/dev/null || true)"
  mkdir -p "${job_dir}/tmp" "${job_dir}/manifests"

  echo "=== Filtering OSM categories (${job_id}) ==="
  osmium tags-filter "$input_pbf" \
    w/highway w/building w/railway n/railway \
    w/waterway w/natural n/natural w/leisure w/landuse n/landuse \
    n/amenity w/amenity n/tourism w/tourism n/shop n/place \
    -o "$tmp_pbf" --overwrite

  echo "=== Exporting streaming RFC 8142 GeoJSONSeq (${job_id}) ==="
  osmium export "$tmp_pbf" \
    -f geojsonseq -a id,type,version,timestamp \
    -o "$seq_file" --overwrite

  rm -f "$tmp_pbf"

  echo "=== Building chunk index & validation report (${job_id}) ==="
  local chunk_args=(
    --region "$country"
    --input "$seq_file"
    --out "$job_dir"
    --version "$version"
    --max-open-files "$MAX_OPEN_FILES"
  )
  if [[ -n "$osm_timestamp" ]]; then
    chunk_args+=(--osm-timestamp "$osm_timestamp")
  fi
  if [[ "$EMIT_CHUNKS" == "1" ]]; then
    chunk_args+=(--emit-chunks)
  fi
  if [[ "$EMIT_RUNTIME_CHUNKS" == "1" ]]; then
    chunk_args+=(--emit-runtime-chunks)
  fi

  if command -v /usr/bin/time >/dev/null 2>&1; then
    /usr/bin/time -v -o "$time_log" tsx "${SCRIPT_DIR}/build-gameplay-chunks.ts" "${chunk_args[@]}"
  else
    tsx "${SCRIPT_DIR}/build-gameplay-chunks.ts" "${chunk_args[@]}"
  fi

  # Free large temporary GeoJSONSeq after validated report exists
  if [[ -f "${job_dir}/manifests/validation_report.json" ]]; then
    rm -f "$seq_file"
  fi
}

case "$MODE" in
  england-region)
    SLUG="${2:?Region slug required (e.g. rutland)}"
    PBF_URL="${3:?Official Geofabrik PBF URL required}"
    OUT_ROOT="${4:-/data/out/processing}"
    VERSION="${5:-v1}"

    if [[ ! "$SLUG" =~ ^[a-z0-9-]+$ ]]; then
      echo "ERROR: Invalid region slug '$SLUG'." >&2
      exit 1
    fi
    if [[ "$PBF_URL" != https://download.geofabrik.de/* ]]; then
      echo "ERROR: Refusing non-Geofabrik URL: $PBF_URL" >&2
      exit 1
    fi

    JOB_DIR="${OUT_ROOT}/england/regions/${SLUG}"
    LOG_DIR="${OUT_ROOT}/england/logs"
    TMP_IN="${JOB_DIR}/tmp/${SLUG}.osm.pbf"
    mkdir -p "$JOB_DIR/tmp" "$LOG_DIR"
    exec > >(tee -a "${LOG_DIR}/${SLUG}.log") 2>&1

    echo "=== England Regional Job: ${SLUG} (${VERSION}) ==="
    check_resources "$JOB_DIR"

    EXPECTED_MD5="$(curl -fsSL "${PBF_URL}.md5" | awk '{print $1}')"
    CP_FILE="${OUT_ROOT}/england/checkpoints/${SLUG}.checkpoint.json"
    if [[ "$FORCE_RERUN" != "1" && -f "$CP_FILE" ]]; then
      PREV_STATUS="$(node -e "const r=require(process.argv[1]); console.log(r.status+'|'+(r.sourceMd5||''));" "$CP_FILE" 2>/dev/null || echo "")"
      if [[ "$PREV_STATUS" == "completed|${EXPECTED_MD5}" ]]; then
        echo "SKIP: ${SLUG} already completed with matching MD5 ${EXPECTED_MD5}."
        exit 0
      fi
    fi

    write_checkpoint "$OUT_ROOT" "england" "$SLUG" "$PBF_URL" "$VERSION" "downloading" "$EXPECTED_MD5" 0 "null" "" ""
    curl -fSL -C - "$PBF_URL" -o "$TMP_IN"
    ACTUAL_MD5="$(md5sum "$TMP_IN" | awk '{print $1}')"
    INPUT_BYTES="$(stat -c%s "$TMP_IN")"
    if [[ "${ACTUAL_MD5,,}" != "${EXPECTED_MD5,,}" ]]; then
      write_checkpoint "$OUT_ROOT" "england" "$SLUG" "$PBF_URL" "$VERSION" "failed" "$EXPECTED_MD5" "$INPUT_BYTES" "null" "" "MD5 mismatch: got ${ACTUAL_MD5}"
      rm -f "$TMP_IN"
      echo "ERROR: MD5 mismatch for ${SLUG}: expected ${EXPECTED_MD5}, got ${ACTUAL_MD5}" >&2
      exit 2
    fi

    write_checkpoint "$OUT_ROOT" "england" "$SLUG" "$PBF_URL" "$VERSION" "processing" "$EXPECTED_MD5" "$INPUT_BYTES" "null" "" ""
    if run_osmium_to_chunks "england" "$SLUG" "$TMP_IN" "$JOB_DIR" "$VERSION"; then
      PEAK_MB="$(measure_peak_mb "${JOB_DIR}/tmp/${SLUG}-time.log")"
      rm -rf "${JOB_DIR}/tmp"
      write_checkpoint "$OUT_ROOT" "england" "$SLUG" "$PBF_URL" "$VERSION" "completed" "$EXPECTED_MD5" "$INPUT_BYTES" "$PEAK_MB" "${JOB_DIR}/manifests/validation_report.json" ""
      echo "COMPLETED: ${SLUG} (peakRSS=${PEAK_MB} MB)"
    else
      PEAK_MB="$(measure_peak_mb "${JOB_DIR}/tmp/${SLUG}-time.log")"
      write_checkpoint "$OUT_ROOT" "england" "$SLUG" "$PBF_URL" "$VERSION" "failed" "$EXPECTED_MD5" "$INPUT_BYTES" "$PEAK_MB" "" "Processing failed; inspect ${LOG_DIR}/${SLUG}.log"
      exit 1
    fi
    ;;

  scotland-bbox)
    JOB_ID="${2:?Job ID required (e.g. scotland-01-borders)}"
    BBOX="${3:?BBox required: west,south,east,north}"
    INPUT_PBF="${4:?Input scotland-latest.osm.pbf path required}"
    OUT_ROOT="${5:-/data/out/processing}"
    VERSION="${6:-v1}"

    if [[ ! -f "$INPUT_PBF" ]]; then
      echo "ERROR: Input Scotland PBF not found: $INPUT_PBF" >&2
      exit 1
    fi
    JOB_DIR="${OUT_ROOT}/scotland/chunks/${JOB_ID}"
    LOG_DIR="${OUT_ROOT}/scotland/logs"
    EXTRACT_PBF="${JOB_DIR}/tmp/${JOB_ID}.osm.pbf"
    mkdir -p "$JOB_DIR/tmp" "$LOG_DIR"
    exec > >(tee -a "${LOG_DIR}/${JOB_ID}.log") 2>&1

    echo "=== Scotland Sequential BBox Job: ${JOB_ID} (${BBOX}) ==="
    check_resources "$JOB_DIR"

    SRC_MD5="$(md5sum "$INPUT_PBF" | awk '{print $1}')"
    INPUT_BYTES="$(stat -c%s "$INPUT_PBF")"
    write_checkpoint "$OUT_ROOT" "scotland" "$JOB_ID" "$INPUT_PBF" "$VERSION" "processing" "$SRC_MD5" "$INPUT_BYTES" "null" "" ""

    # complete_ways preserves ways crossing bbox edges without silently dropping geometry
    osmium extract --bbox="$BBOX" --strategy=complete_ways "$INPUT_PBF" -o "$EXTRACT_PBF" --overwrite
    if run_osmium_to_chunks "scotland" "$JOB_ID" "$EXTRACT_PBF" "$JOB_DIR" "$VERSION"; then
      PEAK_MB="$(measure_peak_mb "${JOB_DIR}/tmp/${JOB_ID}-time.log")"
      rm -rf "${JOB_DIR}/tmp"
      write_checkpoint "$OUT_ROOT" "scotland" "$JOB_ID" "$INPUT_PBF" "$VERSION" "completed" "$SRC_MD5" "$INPUT_BYTES" "$PEAK_MB" "${JOB_DIR}/manifests/validation_report.json" ""
      echo "COMPLETED: ${JOB_ID} (peakRSS=${PEAK_MB} MB)"
    else
      PEAK_MB="$(measure_peak_mb "${JOB_DIR}/tmp/${JOB_ID}-time.log")"
      write_checkpoint "$OUT_ROOT" "scotland" "$JOB_ID" "$INPUT_PBF" "$VERSION" "failed" "$SRC_MD5" "$INPUT_BYTES" "$PEAK_MB" "" "Scotland bbox processing failed"
      exit 1
    fi
    ;;

  shortbread-convert)
    if ! command -v pmtiles >/dev/null 2>&1; then
      echo "ERROR: Shortbread conversion requires PMTiles tools. Rebuild the geography image with --build-arg INSTALL_PMTILES_TOOLS=1." >&2
      exit 3
    fi
    INPUT_ARCHIVE="${2:?Input Shortbread .mbtiles path required}"
    OUTPUT_PMTILES="${3:?Output .pmtiles path required}"
    mkdir -p "$(dirname "$OUTPUT_PMTILES")"

    echo "=== Inspecting Shortbread archive format ==="
    tsx "${SCRIPT_DIR}/shortbread-helper.ts" "$INPUT_ARCHIVE"

    echo "=== Inspecting MBTiles metadata ==="
    sqlite3 "$INPUT_ARCHIVE" "SELECT name, value FROM metadata ORDER BY name;" || true

    echo "=== Converting MBTiles -> PMTiles v3 (official PMTiles CLI) ==="
    pmtiles convert "$INPUT_ARCHIVE" "$OUTPUT_PMTILES"
    pmtiles verify "$OUTPUT_PMTILES"
    tsx "${SCRIPT_DIR}/validate-pmtiles.ts" "$OUTPUT_PMTILES"
    sha256sum "$OUTPUT_PMTILES" > "${OUTPUT_PMTILES}.sha256"
    echo "COMPLETE: ${OUTPUT_PMTILES}"
    ;;

  *)
    echo "ERROR: Unknown mode '$MODE'. Use england-region | scotland-bbox | shortbread-convert." >&2
    exit 1
    ;;
esac
