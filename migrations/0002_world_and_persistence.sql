-- Project Atlas — Phase 02 Additive Cloudflare D1 Migration
-- Never modifies or deletes 0001_initial_schema.sql.
-- Adds chunk/asset release manifests with strict lifecycle checks,
-- versioned cloud saves for optimistic concurrency (409 Conflict),
-- player profile metadata, and per-player settings.

CREATE TABLE IF NOT EXISTS world_chunk_manifests (
  chunk_id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL CHECK (region_id IN ('england', 'scotland')),
  dataset_version TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  sha256 TEXT,
  byte_size INTEGER NOT NULL DEFAULT 0,
  bounds_south REAL NOT NULL,
  bounds_west REAL NOT NULL,
  bounds_north REAL NOT NULL,
  bounds_east REAL NOT NULL,
  building_count INTEGER NOT NULL DEFAULT 0,
  road_count INTEGER NOT NULL DEFAULT 0,
  railway_count INTEGER NOT NULL DEFAULT 0,
  natural_count INTEGER NOT NULL DEFAULT 0,
  poi_count INTEGER NOT NULL DEFAULT 0,
  release_state TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (release_state IN ('DRAFT', 'PROCESSING', 'VALIDATING', 'UPLOADING', 'READY', 'PUBLISHED', 'FAILED')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wcm_region_state ON world_chunk_manifests(region_id, release_state);

CREATE TABLE IF NOT EXISTS world_asset_manifests (
  asset_id TEXT PRIMARY KEY,
  region_id TEXT CHECK (region_id IN ('england', 'scotland', 'shared')),
  dataset_version TEXT NOT NULL,
  asset_kind TEXT NOT NULL CHECK (asset_kind IN ('pmtiles', 'manifest', 'chunk', 'audio', 'texture', 'model', 'dem')),
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  etag TEXT,
  release_state TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (release_state IN ('DRAFT', 'PROCESSING', 'VALIDATING', 'UPLOADING', 'READY', 'PUBLISHED', 'FAILED')),
  min_zoom INTEGER,
  max_zoom INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_wam_kind_state ON world_asset_manifests(asset_kind, release_state);

CREATE TABLE IF NOT EXISTS player_profiles (
  player_id TEXT PRIMARY KEY,
  is_guest INTEGER NOT NULL DEFAULT 1,
  last_region_id TEXT CHECK (last_region_id IN ('england', 'scotland')),
  last_chunk_id TEXT,
  total_discovered_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS player_save_versions (
  slot_id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  slot_number INTEGER NOT NULL CHECK (slot_number BETWEEN 1 AND 5),
  label TEXT NOT NULL,
  region_id TEXT NOT NULL CHECK (region_id IN ('england', 'scotland')),
  chunk_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_bytes INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  schema_version TEXT NOT NULL DEFAULT '2.0.0',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(player_id, slot_number),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_psv_player ON player_save_versions(player_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS player_discovered_locations (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  chunk_id TEXT NOT NULL,
  osm_id INTEGER,
  building_id TEXT,
  label TEXT NOT NULL,
  discovered_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(player_id, building_id),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pdl_player ON player_discovered_locations(player_id);

CREATE TABLE IF NOT EXISTS player_game_settings (
  player_id TEXT PRIMARY KEY,
  settings_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
