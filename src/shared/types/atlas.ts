export type RegionId = 'england' | 'scotland';

export type BuildingCategory =
  | 'cafe'
  | 'restaurant'
  | 'hotel'
  | 'office'
  | 'retail'
  | 'museum'
  | 'government'
  | 'civic'
  | 'station'
  | 'residential'
  | 'commercial';

export type InteriorTemplateId =
  | 'cafe'
  | 'restaurant'
  | 'hotel'
  | 'office'
  | 'retail'
  | 'museum'
  | 'residential'
  | 'underground'
  | 'safehouse'
  | 'private-lounge'
  | 'casino-lounge';

export type GraphicsPreset = 'AUTO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type TextureQuality = 'low' | 'medium' | 'high';
export type EnvironmentDetailLevel = 'low' | 'medium' | 'high';
export type LightingQuality = 'low' | 'medium' | 'high';
export type CameraMode = 'third-person' | 'first-person';
export type WeatherMode = 'clear' | 'cloudy' | 'overcast' | 'rain' | 'fog' | 'mist';
export type TextScale = 'default' | 'large' | 'xl';
export type ChunkLoadState = 'loading' | 'loaded' | 'failed' | 'unloaded';

export type StreamChunkState =
  | 'UNLOADED'
  | 'QUEUED'
  | 'LOADING'
  | 'LOADED'
  | 'ACTIVE'
  | 'UNLOADING'
  | 'FAILED';

export type RegionAvailabilityState =
  | 'NOT_AVAILABLE'
  | 'DISCOVERED'
  | 'DOWNLOADED'
  | 'PROCESSING'
  | 'PROCESSED'
  | 'VALIDATED'
  | 'PLAYABLE'
  | 'FAILED';

export interface KeyBindings {
  forward: string;
  backward: string;
  left: string;
  right: string;
  sprint: string;
  jump: string;
  interact: string;
  cameraToggle: string;
  mapToggle: string;
  pause: string;
  handbrake?: string;
  lightsToggle?: string;
  horn?: string;
}

export interface RendererCapabilitiesInfo {
  backend: 'webgl2' | 'webgpu-available-webgl2-active';
  webGpuSupported: boolean;
  webGpuAdapterName: string | null;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  maxTextureSize: number;
  contextLost: boolean;
}

export interface InputDeviceStatus {
  gamepadConnected: boolean;
  gamepadName: string | null;
}

export type AppScreen =
  | 'main-menu'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'world-map'
  | 'missions'
  | 'journal'
  | 'investigation'
  | 'player'
  | 'settings'
  | 'accessibility'
  | 'credits';

export interface OsmBuilding {
  id: string;
  osmId: number;
  name: string | null;
  category: BuildingCategory;
  osmBuildingTag: string;
  height: number;
  levels: number;
  heightEstimated: boolean;
  roofShape: string;
  material: string;
  address: string | null;
  coordinates: Array<[number, number]>; // outer ring [lon, lat]
  holeCoordinates?: Array<Array<[number, number]>>; // optional polygon holes [lon, lat]
  footprint: Array<[number, number]>; // outer ring local [x, z] meters
  holes?: Array<Array<[number, number]>>; // optional local polygon holes [x, z] meters
  center: [number, number]; // local [x, z]
  centerLatLon: [number, number]; // [lon, lat]
  entranceLatLon?: [number, number];
  isMultiPolygonPart?: boolean;
  interiorTemplate: InteriorTemplateId | null;
  enterable: boolean;
  source: string;
}

export interface OsmRoad {
  id: string;
  osmId: number;
  name: string | null;
  highway: string;
  width: number;
  surface: string;
  oneway?: 'yes' | 'no' | '-1';
  bridge?: boolean;
  tunnel?: boolean;
  layer?: number;
  isPedestrian?: boolean;
  isCycleway?: boolean;
  sourceRoadId?: string;
  coordinates: Array<[number, number]>;
  points: Array<[number, number]>;
}

export interface OsmRailway {
  id: string;
  osmId: number;
  name: string | null;
  railway: string;
  bridge?: boolean;
  tunnel?: boolean;
  layer?: number;
  coordinates: Array<[number, number]>;
  points: Array<[number, number]>;
}

export interface OsmArea {
  id: string;
  osmId: number;
  name: string | null;
  kind: string;
  coordinates: Array<[number, number]>;
  holeCoordinates?: Array<Array<[number, number]>>;
  footprint?: Array<[number, number]>;
  holes?: Array<Array<[number, number]>>;
  points?: Array<[number, number]>;
}

export interface OsmPoi {
  id: string;
  osmId: number;
  name: string | null;
  category: string;
  address: string | null;
  lat: number;
  lon: number;
  local: [number, number];
}

export interface WorldTerrainGrid {
  columns: number;
  rows: number;
  /** Row-major local floating-origin sample points in metres. */
  points: Array<{ x: number; z: number; elevationM: number }>;
  source: string;
  referenceElevationM: number;
  verticalAccuracyM?: number;
}

export interface WorldChunkData {
  chunkId: string;
  regionId: RegionId;
  city: string;
  district: string;
  displayName: string;
  bounds: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
  origin: {
    lat: number;
    lon: number;
  };
  terrain?: WorldTerrainGrid;
  metadata: {
    source: string;
    attribution: string;
    licence: string;
    licenceUrl: string;
    osmTimestamp: string;
    fetchedAt: string;
    datasetVersion: string;
    status: string;
    projectionEpsg?: string;
    validationStatus?: 'valid' | 'warnings' | 'invalid';
    integrityHash?: string;
  };
  counts: {
    buildings: number;
    enterableBuildings: number;
    roads: number;
    railways: number;
    greenAreas: number;
    waterAreas: number;
    pois: number;
  };
  buildings: OsmBuilding[];
  roads: OsmRoad[];
  railways: OsmRailway[];
  greenAreas: OsmArea[];
  waterAreas: OsmArea[];
  pois: OsmPoi[];
}

export interface UkSettlement {
  id: string;
  osmId: number;
  name: string;
  place: string;
  region: RegionId;
  lat: number;
  lon: number;
  population: number | null;
}

export type MissionStatus =
  | 'incoming'
  | 'active'
  | 'declined'
  | 'ignored'
  | 'completed'
  | 'expired';

export type MissionTrigger =
  | 'arrive-chunk'
  | 'enter-building'
  | 'talk-npc'
  | 'collect-evidence'
  | 'solve-puzzle';

export interface MissionObjective {
  id: string;
  label: string;
  completed: boolean;
  trigger?: MissionTrigger;
  targetId?: string;
}

export interface MissionChoice {
  id: string;
  label: string;
  description: string;
  outcome: string;
}

export interface MissionRecord {
  id: string;
  title: string;
  regionId: RegionId;
  chunkId: string;
  locationLabel: string;
  sender: string;
  priority: 'standard' | 'high' | 'urgent';
  briefing: string;
  context: string;
  chapter: number;
  cinematicIntro: string;
  debrief: string;
  prerequisiteMissionId?: string;
  choices?: MissionChoice[];
  selectedChoiceId?: string;
  status: MissionStatus;
  objectives: MissionObjective[];
  updatedAt: string;
}

export type NpcCategory = 'civilian' | 'office' | 'commercial' | 'service' | 'story';
export type NpcLodTier = 'NEAR' | 'MID' | 'FAR';

export interface NpcProfile {
  id: string;
  name: string;
  role: string;
  category: NpcCategory;
  chunkId: string;
  interiorId?: string | null;
  personality: string;
  greeting: string;
  followUp: string;
  trustScore: number;
  encounters: number;
  scheduleSummary: string;
  memoryNotes: string[];
}

export interface JournalEntry {
  id: string;
  kind: 'location' | 'character' | 'discovery' | 'event' | 'note';
  title: string;
  subtitle: string;
  body: string;
  timestamp: string;
  chunkId?: string;
}

export interface MapBookmark {
  id: string;
  label: string;
  regionId: RegionId;
  lat: number;
  lon: number;
  chunkId?: string;
}

export interface AudioSettings {
  master: number;
  music: number;
  dialogue: number;
  environment: number;
  effects: number;
  muted: boolean;
}

export interface GameSettings {
  graphicsPreset: GraphicsPreset;
  shadowQuality: ShadowQuality;
  renderScale: number; // 0.5..1.5
  textureQuality: TextureQuality;
  antialiasing: boolean;
  viewDistance: number; // 240..850
  environmentDetail: EnvironmentDetailLevel;
  weatherEffectsEnabled: boolean;
  lightingQuality: LightingQuality;
  cameraMode: CameraMode;
  weather: WeatherMode;
  gameTimeMinutes: number; // 0..1440
  timePaused: boolean;
  subtitlesEnabled: boolean;
  textScale: TextScale;
  highContrast: boolean;
  reducedMotion: boolean;
  mouseSensitivity: number;
  gamepadSensitivity: number;
  gamepadDeadzone: number;
  invertY: boolean;
  touchControlsEnabled: boolean;
  keyBindings: KeyBindings;
  audio: AudioSettings;
}

export interface SaveSlotPayload {
  schemaVersion: string;
  slotNumber: number;
  label: string;
  savedAt: string;
  regionId: RegionId;
  chunkId: string;
  position: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  cameraMode: CameraMode;
  interiorBuildingId: string | null;
  gameTimeMinutes: number;
  weather: WeatherMode;
  discoveredBuildingIds: string[];
  missions: Array<{ id: string; status: MissionStatus; objectives: MissionObjective[]; selectedChoiceId?: string }>;
  investigation?: import('../../game/investigation').InvestigationState;
  journal: JournalEntry[];
  bookmarks: MapBookmark[];
  npcMemory: Record<string, { encounters: number; trustScore: number; notes: string[] }>;
  npcSimulation?: Record<string, import('../../game/npc/npcTypes').NpcPersistedRecord>;
  vehicles?: import('../../game/vehicle/vehicleTypes').PersistedVehicleRecord[];
}

export interface InteractionPrompt {
  id: string;
  type: 'building-enter' | 'building-exit' | 'elevator' | 'npc' | 'prop' | 'vehicle';
  label: string;
  detail: string;
  buildingId?: string;
  npcId?: string;
  templateId?: InteriorTemplateId;
  clueId?: string;
}

export interface HudSnapshot {
  chunkId: string;
  regionId: RegionId;
  city: string;
  locationLabel: string;
  insideBuildingName: string | null;
  insideTemplate: InteriorTemplateId | null;
  inVehicle: boolean;
  lat: number;
  lon: number;
  headingDeg: number;
  playerX: number;
  playerZ: number;
  cameraMode: CameraMode;
  gameTimeMinutes: number;
  weather: WeatherMode;
  interaction: InteractionPrompt | null;
  nearNpcCount: number;
  totalNpcCount: number;
  loadedChunkCount: number;
  activeBuildingCount: number;
  vehicle?: import('../../game/vehicle/vehicleTypes').VehicleHudSnapshot;
}

export interface EngineTelemetry {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  visibleTriangles: number;
  loadedChunks: number;
  activeNpcs: number;
}
