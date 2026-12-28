-- Project Atlas — Cloudflare D1 Initial Relational Schema
-- Strictly structured metadata & gameplay records (no multi-gigabyte raw OSM geometry).
-- Large geographic chunks, GLB models, and audio bundles reside in Cloudflare R2.

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  codename TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS player_preferences (
  player_id TEXT PRIMARY KEY,
  graphics_preset TEXT NOT NULL DEFAULT 'HIGH' CHECK (graphics_preset IN ('LOW', 'MEDIUM', 'HIGH', 'ULTRA')),
  camera_mode TEXT NOT NULL DEFAULT 'third-person' CHECK (camera_mode IN ('third-person', 'first-person')),
  subtitles_enabled INTEGER NOT NULL DEFAULT 1,
  text_scale TEXT NOT NULL DEFAULT 'default' CHECK (text_scale IN ('default', 'large', 'xl')),
  high_contrast INTEGER NOT NULL DEFAULT 0,
  reduced_motion INTEGER NOT NULL DEFAULT 0,
  mouse_sensitivity REAL NOT NULL DEFAULT 1.0,
  master_volume REAL NOT NULL DEFAULT 0.75,
  music_volume REAL NOT NULL DEFAULT 0.45,
  dialogue_volume REAL NOT NULL DEFAULT 0.90,
  environment_volume REAL NOT NULL DEFAULT 0.70,
  effects_volume REAL NOT NULL DEFAULT 0.80,
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS player_sessions (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_player_sessions_player ON player_sessions(player_id);

CREATE TABLE IF NOT EXISTS save_slots (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  slot_number INTEGER NOT NULL CHECK (slot_number BETWEEN 1 AND 5),
  label TEXT NOT NULL,
  region_id TEXT NOT NULL,
  chunk_id TEXT NOT NULL,
  pos_x REAL NOT NULL,
  pos_y REAL NOT NULL,
  pos_z REAL NOT NULL,
  yaw REAL NOT NULL,
  pitch REAL NOT NULL,
  camera_mode TEXT NOT NULL DEFAULT 'third-person',
  interior_building_id TEXT,
  game_time_minutes REAL NOT NULL DEFAULT 1050,
  weather TEXT NOT NULL DEFAULT 'overcast',
  schema_version TEXT NOT NULL DEFAULT '1.0.0',
  saved_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(player_id, slot_number),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_save_slots_player ON save_slots(player_id);

CREATE TABLE IF NOT EXISTS mission_definitions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  region_id TEXT NOT NULL,
  chunk_id TEXT NOT NULL,
  location_label TEXT NOT NULL,
  briefing TEXT NOT NULL,
  context TEXT NOT NULL,
  objectives_json TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'standard' CHECK (priority IN ('standard', 'high', 'urgent')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS player_missions (
  player_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('incoming', 'active', 'declined', 'ignored', 'completed', 'expired')),
  progress_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (player_id, mission_id),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
  FOREIGN KEY (mission_id) REFERENCES mission_definitions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS discovered_locations (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  chunk_id TEXT NOT NULL,
  osm_id TEXT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  region_id TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  notes TEXT DEFAULT '',
  discovered_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_discovered_player ON discovered_locations(player_id);

CREATE TABLE IF NOT EXISTS npc_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('civilian', 'office', 'commercial', 'service', 'story')),
  chunk_id TEXT NOT NULL,
  personality_json TEXT NOT NULL DEFAULT '{}',
  schedule_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS npc_relationships (
  player_id TEXT NOT NULL,
  npc_id TEXT NOT NULL,
  trust_score INTEGER NOT NULL DEFAULT 0,
  encounters INTEGER NOT NULL DEFAULT 0,
  last_interaction_at TEXT,
  PRIMARY KEY (player_id, npc_id),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
  FOREIGN KEY (npc_id) REFERENCES npc_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS npc_memory_records (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  npc_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
  FOREIGN KEY (npc_id) REFERENCES npc_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS world_dataset_versions (
  id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_timestamp TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  replication_sequence INTEGER,
  licence TEXT NOT NULL DEFAULT 'ODbL 1.0',
  status TEXT NOT NULL,
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS world_regions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL,
  bounds_json TEXT NOT NULL,
  coverage_status TEXT NOT NULL,
  dataset_version_id TEXT,
  FOREIGN KEY (dataset_version_id) REFERENCES world_dataset_versions(id)
);

CREATE TABLE IF NOT EXISTS world_chunks (
  id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL,
  city TEXT,
  district TEXT,
  bounds_json TEXT NOT NULL,
  r2_manifest_key TEXT NOT NULL,
  building_count INTEGER NOT NULL DEFAULT 0,
  road_count INTEGER NOT NULL DEFAULT 0,
  poi_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  dataset_version TEXT NOT NULL,
  FOREIGN KEY (region_id) REFERENCES world_regions(id)
);
CREATE INDEX IF NOT EXISTS idx_world_chunks_region ON world_chunks(region_id);

CREATE TABLE IF NOT EXISTS building_metadata (
  id TEXT PRIMARY KEY,
  chunk_id TEXT NOT NULL,
  osm_id INTEGER NOT NULL,
  name TEXT,
  category TEXT NOT NULL,
  height REAL NOT NULL,
  levels INTEGER NOT NULL,
  height_estimated INTEGER NOT NULL DEFAULT 1,
  enterable INTEGER NOT NULL DEFAULT 0,
  interior_template TEXT,
  address TEXT,
  FOREIGN KEY (chunk_id) REFERENCES world_chunks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_buildings_chunk ON building_metadata(chunk_id);

CREATE TABLE IF NOT EXISTS asset_metadata (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  asset_type TEXT NOT NULL,
  category TEXT NOT NULL,
  licence TEXT NOT NULL,
  attribution TEXT,
  source_url TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS game_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
