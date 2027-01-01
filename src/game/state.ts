import type {
  GameSettings,
  KeyBindings,
  MissionRecord,
  MissionStatus,
  SaveSlotPayload,
} from '../shared/types/atlas';

export const SAVE_SCHEMA_VERSION = '1.0.0';

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  jump: 'Space',
  interact: 'KeyE',
  cameraToggle: 'KeyV',
  mapToggle: 'Tab',
  pause: 'Escape',
  handbrake: 'Space',
  lightsToggle: 'KeyL',
  horn: 'KeyH',
};

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsPreset: 'AUTO',
  shadowQuality: 'medium',
  renderScale: 1.0,
  textureQuality: 'high',
  antialiasing: true,
  viewDistance: 600,
  environmentDetail: 'high',
  weatherEffectsEnabled: true,
  lightingQuality: 'high',
  cameraMode: 'third-person',
  weather: 'fog',
  gameTimeMinutes: 17 * 60 + 40, // 17:40 cinematic twilight
  timePaused: false,
  subtitlesEnabled: true,
  textScale: 'default',
  highContrast: false,
  reducedMotion: false,
  mouseSensitivity: 1.0,
  gamepadSensitivity: 1.0,
  gamepadDeadzone: 0.16,
  invertY: false,
  touchControlsEnabled: false,
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
  audio: {
    master: 0.75,
    music: 0.35,
    dialogue: 0.9,
    environment: 0.65,
    effects: 0.75,
    muted: false,
  },
};

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'Space') return 'Space';
  if (code === 'Escape') return 'Esc';
  return code;
}

export function formatGameClock(minutes: number): string {
  const norm = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, '0');
  const mm = String(norm % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getTimeOfDayLabel(minutes: number): string {
  const norm = ((minutes % 1440) + 1440) % 1440;
  if (norm < 300 || norm >= 1260) return 'Night';
  if (norm < 420) return 'Sunrise';
  if (norm < 720) return 'Morning';
  if (norm < 1020) return 'Afternoon';
  if (norm < 1140) return 'Sunset';
  return 'Evening';
}

export function isMissionUnlocked(mission: MissionRecord, missions: MissionRecord[]): boolean {
  if (!mission.prerequisiteMissionId) return true;
  return missions.some((candidate) =>
    candidate.id === mission.prerequisiteMissionId && candidate.status === 'completed'
  );
}

export function transitionMissionStatus(
  missions: MissionRecord[],
  missionId: string,
  nextStatus: MissionStatus,
  nowIso = new Date().toISOString()
): MissionRecord[] {
  const target = missions.find((mission) => mission.id === missionId);
  if (!target) return missions;
  if (nextStatus === 'active' && !isMissionUnlocked(target, missions)) return missions;
  if (nextStatus === 'active' && missions.some((mission) => mission.id !== missionId && mission.status === 'active')) {
    return missions;
  }
  return missions.map((mission) =>
    mission.id === missionId ? { ...mission, status: nextStatus, updatedAt: nowIso } : mission
  );
}

function applyObjectiveCompletion(
  mission: MissionRecord,
  objectiveId: string,
  nowIso: string
): MissionRecord {
  let changed = false;
  const objectives = mission.objectives.map((objective) => {
    if (objective.id !== objectiveId || objective.completed) return objective;
    changed = true;
    return { ...objective, completed: true };
  });
  if (!changed) return mission;
  const completed = objectives.length > 0 && objectives.every((objective) => objective.completed);
  return {
    ...mission,
    objectives,
    status: completed ? 'completed' : mission.status,
    updatedAt: nowIso,
  };
}

export function completeMissionObjective(
  missions: MissionRecord[],
  objectiveId: string,
  nowIso = new Date().toISOString()
): MissionRecord[] {
  return missions.map((mission) =>
    mission.status === 'active' ? applyObjectiveCompletion(mission, objectiveId, nowIso) : mission
  );
}

export function completeMissionTrigger(
  missions: MissionRecord[],
  trigger: MissionRecord['objectives'][number]['trigger'],
  targetId?: string,
  nowIso = new Date().toISOString()
): MissionRecord[] {
  if (!trigger) return missions;
  return missions.map((mission) => {
    if (mission.status !== 'active') return mission;
    const matching = mission.objectives.filter((objective) =>
      objective.trigger === trigger && (!objective.targetId || objective.targetId === targetId)
    );
    return matching.reduce(
      (current, objective) => applyObjectiveCompletion(current, objective.id, nowIso),
      mission
    );
  });
}

export function selectMissionChoice(
  missions: MissionRecord[],
  missionId: string,
  choiceId: string,
  nowIso = new Date().toISOString()
): MissionRecord[] {
  return missions.map((mission) => {
    if (mission.id !== missionId || mission.status !== 'completed') return mission;
    if (!mission.choices?.some((choice) => choice.id === choiceId)) return mission;
    return { ...mission, selectedChoiceId: choiceId, updatedAt: nowIso };
  });
}

export function migrateSavePayload(raw: unknown): SaveSlotPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  // Reject unknown/ancient broken schemas explicitly
  if (obj.schemaVersion !== '1.0.0' && obj.schemaVersion !== '0.9.0') {
    return null;
  }
  const pos = obj.position as { x?: unknown; y?: unknown; z?: unknown } | undefined;
  if (!pos || typeof pos.x !== 'number' || typeof pos.z !== 'number') return null;
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;

  const migrated: SaveSlotPayload = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    slotNumber: typeof obj.slotNumber === 'number' ? obj.slotNumber : -1,
    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label : 'Saved Location',
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    regionId: obj.regionId === 'scotland' ? 'scotland' : obj.regionId === 'england' ? 'england' : ('invalid' as 'england'),
    chunkId: typeof obj.chunkId === 'string' ? obj.chunkId : '',
    position: {
      x: pos.x,
      y: typeof pos.y === 'number' && Number.isFinite(pos.y) ? pos.y : 0,
      z: pos.z,
    },
    yaw: typeof obj.yaw === 'number' && Number.isFinite(obj.yaw) ? obj.yaw : 0,
    pitch: typeof obj.pitch === 'number' && Number.isFinite(obj.pitch) ? obj.pitch : 0.12,
    cameraMode: obj.cameraMode === 'first-person' ? 'first-person' : 'third-person',
    interiorBuildingId: typeof obj.interiorBuildingId === 'string' ? obj.interiorBuildingId : null,
    gameTimeMinutes:
      typeof obj.gameTimeMinutes === 'number' && Number.isFinite(obj.gameTimeMinutes)
        ? obj.gameTimeMinutes
        : DEFAULT_SETTINGS.gameTimeMinutes,
    weather:
      obj.weather === 'clear' ||
      obj.weather === 'cloudy' ||
      obj.weather === 'overcast' ||
      obj.weather === 'rain' ||
      obj.weather === 'fog' ||
      obj.weather === 'mist'
        ? obj.weather
        : 'fog',
    discoveredBuildingIds: Array.isArray(obj.discoveredBuildingIds)
      ? obj.discoveredBuildingIds.filter((id): id is string => typeof id === 'string')
      : [],
    missions: Array.isArray(obj.missions) ? (obj.missions as SaveSlotPayload['missions']) : [],
    journal: Array.isArray(obj.journal) ? (obj.journal as SaveSlotPayload['journal']) : [],
    bookmarks: Array.isArray(obj.bookmarks) ? (obj.bookmarks as SaveSlotPayload['bookmarks']) : [],
    npcMemory:
      obj.npcMemory && typeof obj.npcMemory === 'object' && !Array.isArray(obj.npcMemory)
        ? (obj.npcMemory as SaveSlotPayload['npcMemory'])
        : {},
    npcSimulation:
      obj.npcSimulation && typeof obj.npcSimulation === 'object' && !Array.isArray(obj.npcSimulation)
        ? (obj.npcSimulation as SaveSlotPayload['npcSimulation'])
        : undefined,
    vehicles: Array.isArray(obj.vehicles) ? (obj.vehicles as SaveSlotPayload['vehicles']) : undefined,
  };

  return validateSavePayload(migrated);
}

export function validateSavePayload(raw: unknown): SaveSlotPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SaveSlotPayload>;
  if (obj.schemaVersion !== SAVE_SCHEMA_VERSION) return null;
  if (typeof obj.slotNumber !== 'number' || obj.slotNumber < 1 || obj.slotNumber > 5) return null;
  if (obj.regionId !== 'england' && obj.regionId !== 'scotland') return null;
  if (typeof obj.chunkId !== 'string' || !obj.chunkId) return null;
  if (!obj.position || typeof obj.position.x !== 'number' || typeof obj.position.z !== 'number') return null;
  if (!Number.isFinite(obj.position.x) || !Number.isFinite(obj.position.z)) return null;
  if (typeof obj.gameTimeMinutes !== 'number' || !Number.isFinite(obj.gameTimeMinutes)) return null;
  return obj as SaveSlotPayload;
}

const SAVE_STORAGE_KEY = 'project_atlas_saves_v1';
const SETTINGS_STORAGE_KEY = 'project_atlas_settings_v1';

export function loadLocalSaves(): SaveSlotPayload[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => migrateSavePayload(entry))
      .filter((x): x is SaveSlotPayload => x !== null);
  } catch {
    return [];
  }
}

export function persistLocalSave(slot: SaveSlotPayload): SaveSlotPayload[] {
  const existing = loadLocalSaves().filter((s) => s.slotNumber !== slot.slotNumber);
  const next = [...existing, slot].sort((a, b) => a.slotNumber - b.slotNumber);
  localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function deleteLocalSave(slotNumber: number): SaveSlotPayload[] {
  const next = loadLocalSaves().filter((s) => s.slotNumber !== slotNumber);
  localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function loadLocalSettings(): GameSettings {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS }, audio: { ...DEFAULT_SETTINGS.audio } };
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS }, audio: { ...DEFAULT_SETTINGS.audio } };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const renderScale =
      typeof parsed.renderScale === 'number' && Number.isFinite(parsed.renderScale)
        ? Math.max(0.5, Math.min(1.5, parsed.renderScale))
        : DEFAULT_SETTINGS.renderScale;
    const mouseSensitivity =
      typeof parsed.mouseSensitivity === 'number' && Number.isFinite(parsed.mouseSensitivity)
        ? Math.max(0.2, Math.min(3.0, parsed.mouseSensitivity))
        : DEFAULT_SETTINGS.mouseSensitivity;
    const gamepadSensitivity =
      typeof parsed.gamepadSensitivity === 'number' && Number.isFinite(parsed.gamepadSensitivity)
        ? Math.max(0.2, Math.min(3.0, parsed.gamepadSensitivity))
        : DEFAULT_SETTINGS.gamepadSensitivity;
    const gamepadDeadzone =
      typeof parsed.gamepadDeadzone === 'number' && Number.isFinite(parsed.gamepadDeadzone)
        ? Math.max(0.05, Math.min(0.45, parsed.gamepadDeadzone))
        : DEFAULT_SETTINGS.gamepadDeadzone;
    const viewDistance =
      typeof parsed.viewDistance === 'number' && Number.isFinite(parsed.viewDistance)
        ? Math.max(240, Math.min(850, parsed.viewDistance))
        : DEFAULT_SETTINGS.viewDistance;
    // Earlier releases defaulted to HIGH with the exact values below.
    // Migrate that legacy default profile to AUTO so existing installations
    // also receive the new frame-rate-aware 90 FPS quality controller.
    const legacyHighDefault =
      parsed.graphicsPreset === 'HIGH' &&
      (parsed.shadowQuality === undefined || parsed.shadowQuality === 'medium') &&
      (parsed.renderScale === undefined || parsed.renderScale === 1.0) &&
      (parsed.textureQuality === undefined || parsed.textureQuality === 'high') &&
      (parsed.antialiasing === undefined || parsed.antialiasing === true) &&
      (parsed.viewDistance === undefined || parsed.viewDistance === 600) &&
      (parsed.environmentDetail === undefined || parsed.environmentDetail === 'high') &&
      (parsed.lightingQuality === undefined || parsed.lightingQuality === 'high');
    const validPreset = legacyHighDefault
      ? 'AUTO'
      : parsed.graphicsPreset === 'AUTO' ||
          parsed.graphicsPreset === 'LOW' ||
          parsed.graphicsPreset === 'MEDIUM' ||
          parsed.graphicsPreset === 'HIGH' ||
          parsed.graphicsPreset === 'ULTRA'
        ? parsed.graphicsPreset
        : DEFAULT_SETTINGS.graphicsPreset;
    const validWeather =
      parsed.weather === 'clear' ||
      parsed.weather === 'cloudy' ||
      parsed.weather === 'overcast' ||
      parsed.weather === 'rain' ||
      parsed.weather === 'fog' ||
      parsed.weather === 'mist'
        ? parsed.weather
        : DEFAULT_SETTINGS.weather;
    const validEnvDetail =
      parsed.environmentDetail === 'low' ||
      parsed.environmentDetail === 'medium' ||
      parsed.environmentDetail === 'high'
        ? parsed.environmentDetail
        : DEFAULT_SETTINGS.environmentDetail;
    const validLightQuality =
      parsed.lightingQuality === 'low' ||
      parsed.lightingQuality === 'medium' ||
      parsed.lightingQuality === 'high'
        ? parsed.lightingQuality
        : DEFAULT_SETTINGS.lightingQuality;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      graphicsPreset: validPreset,
      weather: validWeather,
      environmentDetail: validEnvDetail,
      lightingQuality: validLightQuality,
      antialiasing: typeof parsed.antialiasing === 'boolean' ? parsed.antialiasing : DEFAULT_SETTINGS.antialiasing,
      weatherEffectsEnabled:
        typeof parsed.weatherEffectsEnabled === 'boolean'
          ? parsed.weatherEffectsEnabled
          : DEFAULT_SETTINGS.weatherEffectsEnabled,
      viewDistance,
      renderScale,
      mouseSensitivity,
      gamepadSensitivity,
      gamepadDeadzone,
      keyBindings: { ...DEFAULT_KEY_BINDINGS, ...(parsed.keyBindings ?? {}) },
      audio: { ...DEFAULT_SETTINGS.audio, ...(parsed.audio ?? {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS }, audio: { ...DEFAULT_SETTINGS.audio } };
  }
}

export function persistLocalSettings(settings: GameSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors in restricted sandboxes
  }
}
