# Project Atlas — Reproducible Geographic Processing Container (Windows Docker Desktop / WSL 2 / Linux)
# Supports:
#   - Default entrypoint: /pipeline/process-full-region.sh (Phase 02.1 full-country mode)
#   - Simplified sequential mode (--entrypoint /pipeline/process-region-sequential.sh):
#       * england-region <slug> <pbf-url> <out-root> <version>
#       * scotland-bbox  <job-id> <west,south,east,north> <input-pbf> <out-root> <version>
#       * shortbread-convert <input.mbtiles> <output.pmtiles>
#
# NOT a production server or hosting backend.

FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    jq \
    sqlite3 \
    time \
    osmium-tool \
    gdal-bin \
    build-essential \
    git \
    libsqlite3-dev \
    zlib1g-dev \
    nodejs \
    npm \
    && rm -rf /var/lib/apt/lists/*

# Install tsx globally so TypeScript pipeline helpers run cleanly offline
RUN npm install -g tsx

# Build maintained tippecanoe (felt/tippecanoe) for GeoJSONSeq -> PMTiles v3
RUN git clone --depth 1 https://github.com/felt/tippecanoe.git /tmp/tippecanoe \
    && make -C /tmp/tippecanoe -j$(nproc) \
    && make -C /tmp/tippecanoe install \
    && rm -rf /tmp/tippecanoe

# Install go-pmtiles CLI for MBTiles -> PMTiles v3 conversion & verification
RUN curl -fsSL https://github.com/protomaps/go-pmtiles/releases/latest/download/go-pmtiles_Linux_x86_64.tar.gz \
    | tar -xz -C /usr/local/bin pmtiles \
    && chmod +x /usr/local/bin/pmtiles

WORKDIR /pipeline
COPY scripts/geography/process-full-region.sh /pipeline/process-full-region.sh
COPY scripts/geography/process-region-sequential.sh /pipeline/process-region-sequential.sh
COPY scripts/geography/partitioner.ts /pipeline/partitioner.ts
COPY scripts/geography/geofabrik-catalogue.ts /pipeline/geofabrik-catalogue.ts
COPY scripts/geography/checkpoint-ledger.ts /pipeline/checkpoint-ledger.ts
COPY scripts/geography/shortbread-helper.ts /pipeline/shortbread-helper.ts
COPY scripts/geography/build-gameplay-chunks.ts /pipeline/build-gameplay-chunks.ts
COPY scripts/geography/validate-pmtiles.ts /pipeline/validate-pmtiles.ts
COPY scripts/geography/upload-r2.ts /pipeline/upload-r2.ts
RUN chmod +x /pipeline/process-full-region.sh /pipeline/process-region-sequential.sh

ENTRYPOINT ["/pipeline/process-full-region.sh"]
