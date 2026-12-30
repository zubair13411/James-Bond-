# Project Atlas — Reproducible Geographic Processing Container (Windows Docker Desktop / WSL 2 / Linux)
# Supports:
#   - Default entrypoint: /pipeline/process-full-region.sh (full-region PBF -> PMTiles + chunks)
#   - Sequential mode: /pipeline/process-region-sequential.sh (one Geofabrik extract or Scotland bbox at a time)
#   - Shortbread MBTiles -> PMTiles conversion
#
# This is an offline-capable processing image, not a production server or hosting backend.

FROM node:22-bookworm-slim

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
    && rm -rf /var/lib/apt/lists/*

# Pin all runtime TypeScript processing to the same Node major as project CI.
RUN npm install --global tsx

# Build maintained tippecanoe (felt/tippecanoe) for GeoJSONSeq -> PMTiles v3.
RUN git clone --depth 1 https://github.com/felt/tippecanoe.git /tmp/tippecanoe \
    && make -C /tmp/tippecanoe -j"$(nproc)" \
    && make -C /tmp/tippecanoe install \
    && rm -rf /tmp/tippecanoe

# Install the official, version-pinned PMTiles CLI for MBTiles conversion and archive verification.
# The release asset includes the version in its filename; the previous unversioned URL returned 404.
ARG PMTILES_VERSION=1.31.2
RUN curl --retry 3 --retry-all-errors -fsSL \
      "https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/go-pmtiles_${PMTILES_VERSION}_Linux_x86_64.tar.gz" \
      -o /tmp/go-pmtiles.tar.gz \
    && tar -tzf /tmp/go-pmtiles.tar.gz | grep -qx pmtiles \
    && tar -xzf /tmp/go-pmtiles.tar.gz -C /usr/local/bin pmtiles \
    && chmod +x /usr/local/bin/pmtiles \
    && rm -f /tmp/go-pmtiles.tar.gz

WORKDIR /pipeline

# The scripts are copied to /pipeline, so their ../../src imports resolve to /src.
# Previously this source tree was omitted, causing runtime module-resolution failures.
COPY src/ /src/

COPY scripts/geography/process-full-region.sh /pipeline/process-full-region.sh
COPY scripts/geography/process-region-sequential.sh /pipeline/process-region-sequential.sh
COPY scripts/geography/partitioner.ts /pipeline/partitioner.ts
COPY scripts/geography/geofabrik-catalogue.ts /pipeline/geofabrik-catalogue.ts
COPY scripts/geography/checkpoint-ledger.ts /pipeline/checkpoint-ledger.ts
COPY scripts/geography/shortbread-helper.ts /pipeline/shortbread-helper.ts
COPY scripts/geography/build-gameplay-chunks.ts /pipeline/build-gameplay-chunks.ts
COPY scripts/geography/build-world-release-manifest.ts /pipeline/build-world-release-manifest.ts
COPY scripts/geography/stage-static-world-assets.ts /pipeline/stage-static-world-assets.ts
COPY scripts/geography/validate-pmtiles.ts /pipeline/validate-pmtiles.ts
COPY scripts/geography/upload-r2.ts /pipeline/upload-r2.ts

RUN chmod +x /pipeline/process-full-region.sh /pipeline/process-region-sequential.sh

ENTRYPOINT ["/pipeline/process-full-region.sh"]
