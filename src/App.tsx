/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppScreen,
  CameraMode,
  EngineTelemetry,
  GameSettings,
  HudSnapshot,
  InputDeviceStatus,
  JournalEntry,
  MapBookmark,
  MissionRecord,
  MissionStatus,
  NpcProfile,
  OsmBuilding,
  RendererCapabilitiesInfo,
  SaveSlotPayload,
  WorldChunkData,
} from './shared/types/atlas';
import type { WorldSectorLocation } from './geospatial/worldDataProvider';
import {
  INITIAL_BOOKMARKS,
  INITIAL_JOURNAL,
  INITIAL_MISSIONS,
  INITIAL_NPC_PROFILES,
} from './shared/constants/missions';
import { ALL_CHUNKS_LIST, getChunkById, LONDON_CHUNK } from './geospatial/worldRegistry';
import { createWorldDataProvider, fetchSettlementWorldChunk } from './geospatial/worldDataProvider';
import {
  type BackendHealthStatus,
  type CloudSaveSummary,
  deleteCloudSave,
  listCloudSaves,
  probeBackendHealth,
  pushCloudSave,
} from './backend/api/cloudSaveClient';
import {
  completeMissionObjective,
  completeMissionTrigger,
  isMissionUnlocked,
  selectMissionChoice,
  formatKeyCode,
  loadLocalSaves,
  loadLocalSettings,
  persistLocalSettings,
  transitionMissionStatus,
} from './game/state';
import {
  deleteSlotAsync,
  loadAllLocalSavesAsync,
  saveSlotAsync,
  type LocalStorageBackend,
} from './game/persistence/saveStore';
import type { AtlasEngine } from './game/engine/AtlasEngine';
import { createInitialInvestigationState, inspectEvidence, collectEvidence, connectEvidence, solveInvestigationPuzzle, isEvidenceAvailable, EVIDENCE_CATALOGUE, INVESTIGATION_PUZZLES, type InvestigationState } from './game/investigation';
import type { DialogueChoiceExecutionResult } from './game/npc/npcDialogue';
import type { NpcDialogueSessionView } from './game/npc/npcTypes';
import type { InteriorLayout } from './game/interiors/templates';
import { MainMenu } from './ui/main-menu/MainMenu';
import { InGameHud } from './ui/hud/InGameHud';
const WorldMapPanel = lazy(() =>
  import('./ui/world-map/WorldMapPanel').then((module) => ({ default: module.WorldMapPanel }))
);
const MissionPanel = lazy(() =>
  import('./ui/panels/MissionPanel').then((module) => ({ default: module.MissionPanel }))
);
const JournalPanel = lazy(() =>
  import('./ui/panels/JournalPanel').then((module) => ({ default: module.JournalPanel }))
);
const InvestigationPanel = lazy(() =>
  import('./ui/panels/InvestigationPanel').then((module) => ({ default: module.InvestigationPanel }))
);
const PlayerPanel = lazy(() =>
  import('./ui/panels/PlayerPanel').then((module) => ({ default: module.PlayerPanel }))
);
const SettingsPanel = lazy(() =>
  import('./ui/panels/SettingsPanel').then((module) => ({ default: module.SettingsPanel }))
);
const AccessibilityPanel = lazy(() =>
  import('./ui/panels/AccessibilityPanel').then((module) => ({ default: module.AccessibilityPanel }))
);
const CreditsPanel = lazy(() =>
  import('./ui/panels/CreditsPanel').then((module) => ({ default: module.CreditsPanel }))
);

const INITIAL_HUD: HudSnapshot = {
  chunkId: LONDON_CHUNK.chunkId,
  regionId: LONDON_CHUNK.regionId,
  city: LONDON_CHUNK.city,
  locationLabel: LONDON_CHUNK.displayName,
  insideBuildingName: null,
  insideTemplate: null,
  inVehicle: false,
  lat: LONDON_CHUNK.origin.lat,
  lon: LONDON_CHUNK.origin.lon,
  headingDeg: 0,
  playerX: 0,
  playerZ: 0,
  cameraMode: 'third-person',
  gameTimeMinutes: 17 * 60 + 40,
  weather: 'fog',
  interaction: null,
  nearNpcCount: 0,
  totalNpcCount: 15,
  loadedChunkCount: 1,
  activeBuildingCount: LONDON_CHUNK.counts.buildings,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AtlasEngine | null>(null);
  const returnScreenRef = useRef<AppScreen>('main-menu');

  const [screen, setScreen] = useState<AppScreen>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1') {
      return 'playing';
    }
    return 'main-menu';
  });
  const [inGameSession, setInGameSession] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1') {
      return true;
    }
    return false;
  });

  const [settings, setSettings] = useState<GameSettings>(() => {
    const loaded = loadLocalSettings();
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return { ...loaded, touchControlsEnabled: true };
    }
    return loaded;
  });

  const [saves, setSaves] = useState<SaveSlotPayload[]>(() => loadLocalSaves());
  const [localStorageBackend, setLocalStorageBackend] = useState<LocalStorageBackend>('indexeddb');
  const [engineReady, setEngineReady] = useState(false);
  const [capabilities, setCapabilities] = useState<RendererCapabilitiesInfo | null>(null);
  const [inputDevice, setInputDevice] = useState<InputDeviceStatus>({ gamepadConnected: false, gamepadName: null });
  const [rendererError, setRendererError] = useState<string | null>(null);
  const [missions, setMissions] = useState<MissionRecord[]>(INITIAL_MISSIONS);
  const missionsRef = useRef(missions);
  missionsRef.current = missions;
  const [npcs, setNpcs] = useState<NpcProfile[]>(INITIAL_NPC_PROFILES);
  const [journal, setJournal] = useState<JournalEntry[]>(INITIAL_JOURNAL);
  const [investigation, setInvestigation] = useState<InvestigationState>(createInitialInvestigationState);
  const [activeClueId, setActiveClueId] = useState<string | undefined>(undefined);
  const [bookmarks, setBookmarks] = useState<MapBookmark[]>(INITIAL_BOOKMARKS);
  const [discoveredBuildingIds, setDiscoveredBuildingIds] = useState<string[]>([]);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const hudRef = useRef(hud);
  hudRef.current = hud;
  const [telemetry, setTelemetry] = useState<EngineTelemetry>({
    fps: 0,
    frameTimeMs: 0,
    drawCalls: 0,
    visibleTriangles: 0,
    loadedChunks: 1,
    activeNpcs: 15,
  });
  const [activeDialogue, setActiveDialogue] = useState<{ name: string; role: string; text: string } | null>(null);
  const [dialogueSession, setDialogueSession] = useState<NpcDialogueSessionView | null>(null);
  const [interiorDisclaimer, setInteriorDisclaimer] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [backendHealth, setBackendHealth] = useState<BackendHealthStatus>({
    reachable: false,
    environment: null,
    d1Bound: false,
    r2Bound: false,
    manifestVersion: null,
  });
  const [cloudSaves, setCloudSaves] = useState<CloudSaveSummary[]>([]);

  useEffect(() => {
    let active = true;
    loadAllLocalSavesAsync().then((res) => {
      if (!active) return;
      setLocalStorageBackend(res.storage);
      setSaves(res.saves);
    });
    probeBackendHealth().then(async (health) => {
      if (!active) return;
      setBackendHealth(health);
      engineRef.current?.setWorldDataProvider(createWorldDataProvider(health));
      if (health.d1Bound) {
        const remote = await listCloudSaves();
        if (active && remote) setCloudSaves(remote);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Apply accessibility CSS attributes to <html>
  useEffect(() => {
    document.documentElement.dataset.textScale = settings.textScale;
    document.documentElement.dataset.contrast = settings.highContrast ? 'high' : 'normal';
    document.documentElement.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
    persistLocalSettings(settings);
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  // Keep document.body.dataset.state aligned with active gameplay mode
  useEffect(() => {
    if (screen === 'playing') {
      document.body.dataset.state = 'playing';
      engineRef.current?.setMode('playing');
    } else if (screen === 'main-menu' && !inGameSession) {
      document.body.dataset.state = 'title';
      engineRef.current?.setMode('title');
    } else {
      document.body.dataset.state = 'paused';
      engineRef.current?.setMode('paused');
    }
  }, [screen, inGameSession]);

  // Keyboard start handshake from main menu (Enter / Space)
  useEffect(() => {
    if (screen !== 'main-menu') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON' || tag === 'A') return;
        e.preventDefault();
        setInGameSession(true);
        setScreen('playing');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen]);

  // Number-key shortcuts (1-4) for branching NPC dialogue choices
  useEffect(() => {
    if (screen !== 'playing' || !dialogueSession || dialogueSession.choices.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const idx = Number.parseInt(e.key, 10) - 1;
      if (idx >= 0 && idx < dialogueSession.choices.length) {
        e.preventDefault();
        engineRef.current?.selectDialogueChoice(dialogueSession.choices[idx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, dialogueSession]);

  const callbacksRef = useRef({
    onHudUpdate: (next: HudSnapshot) => setHud(next),
    onTelemetry: (next: EngineTelemetry) => setTelemetry(next),
    onEnterBuilding: (building: OsmBuilding, layout: InteriorLayout) => {
      setInteriorDisclaimer(layout.disclaimer);
      setActiveDialogue(null);
      setDiscoveredBuildingIds((prev) => (prev.includes(building.id) ? prev : [...prev, building.id]));
      setMissions((prev) => completeMissionTrigger(prev, 'enter-building'));
      setJournal((prev) => {
        if (prev.some((j) => j.id === `loc-${building.id}`)) return prev;
        return [
          {
            id: `loc-${building.id}`,
            kind: 'discovery',
            title: layout.buildingName,
            subtitle: `${layout.templateId} interior · Procedural layout`,
            body: `Entered ${layout.buildingName}. Note: interior furnishings and layout are generated procedurally from the OSM footprint.`,
            timestamp: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    },
    onExitBuilding: () => {
      setInteriorDisclaimer(null);
      setActiveDialogue(null);
      setDialogueSession(null);
    },
    onInspectClue: (clueId: string) => {
      const clue = EVIDENCE_CATALOGUE.find((item) => item.id === clueId);
      if (!clue || !isEvidenceAvailable(clue, missionsRef.current)) {
        showToast('This evidence has not been released in the active case file yet');
        return;
      }
      const requiredChunk = clue.location.includes('Edinburgh')
        ? 'scotland-edinburgh-oldtown'
        : 'england-london-whitehall';
      if (hudRef.current.chunkId !== requiredChunk) {
        showToast('This record belongs to another investigation district');
        return;
      }
      setInvestigation((prev) => inspectEvidence(prev, clueId));
      setActiveClueId(clueId);
      returnScreenRef.current = 'playing';
      setScreen('investigation');
    },
    onTalkNpc: (payload: { npcId: string; name: string; role: string; greeting: string; profileId?: string }) => {
      setActiveDialogue({ name: payload.name, role: payload.role, text: payload.greeting });
      setMissions((prev) =>
        completeMissionTrigger(prev, 'talk-npc', payload.profileId ?? payload.npcId)
      );
      if (payload.profileId) {
        setNpcs((prev) =>
          prev.map((n) =>
            n.id === payload.profileId
              ? { ...n, encounters: n.encounters + 1 }
              : n
          )
        );
      }
    },
    onDialogueUpdate: (view: NpcDialogueSessionView | null) => {
      setDialogueSession(view);
      if (!view) {
        setActiveDialogue(null);
      } else {
        setActiveDialogue({ name: view.name, role: view.role, text: view.text });
      }
    },
    onDialogueOutcome: (result: DialogueChoiceExecutionResult, _npcId: string, profileId?: string) => {
      const { outcome } = result;
      if (outcome.completeObjectiveId) {
        setMissions((prev) => completeMissionObjective(prev, outcome.completeObjectiveId!));
      }
      if (outcome.journalNote) {
        const note = outcome.journalNote;
        setJournal((prev) => {
          if (prev.some((j) => j.id === note.id)) return prev;
          return [
            {
              id: note.id,
              kind: 'character',
              title: note.title,
              subtitle: note.subtitle,
              body: note.body,
              timestamp: new Date().toISOString(),
            },
            ...prev,
          ];
        });
      }
      if (profileId) {
        setNpcs((prev) =>
          prev.map((n) => {
            if (n.id !== profileId) return n;
            const nextNotes =
              outcome.memory && !n.memoryNotes.includes(outcome.memory.summary)
                ? [outcome.memory.summary, ...n.memoryNotes].slice(0, 12)
                : n.memoryNotes;
            return {
              ...n,
              trustScore: Math.max(-5, Math.min(10, n.trustScore + result.trustChanged)),
              memoryNotes: nextNotes,
            };
          })
        );
      }
    },
    onChunkChanged: (chunk: WorldChunkData) => {
      setMissions((prev) => completeMissionTrigger(prev, 'arrive-chunk', chunk.chunkId));
    },
    onPauseToggle: () => {
      setScreen((curr) => (curr === 'playing' ? 'paused' : 'playing'));
    },
    onMapToggle: () => {
      setScreen((curr) => (curr === 'world-map' ? 'playing' : 'world-map'));
    },
    onTimeSync: (minutes: number) => {
      setSettings((prev) => (Math.floor(prev.gameTimeMinutes) === Math.floor(minutes) ? prev : { ...prev, gameTimeMinutes: minutes }));
    },
    onCameraModeSync: (mode: CameraMode) => {
      setSettings((prev) => (prev.cameraMode === mode ? prev : { ...prev, cameraMode: mode }));
    },
  });

  // Load the heavy Three.js runtime only after the React shell has mounted.
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    let engine: AtlasEngine | null = null;
    let cancelled = false;

    void import('./game/engine/AtlasEngine')
      .then(({ AtlasEngine: Engine }) => {
        if (cancelled) return;
        try {
          engine = new Engine(
            mount,
            LONDON_CHUNK,
            settings,
            INITIAL_NPC_PROFILES,
            {
              onHudUpdate: (h) => callbacksRef.current.onHudUpdate(h),
              onTelemetry: (t) => callbacksRef.current.onTelemetry(t),
              onEnterBuilding: (b, l) => callbacksRef.current.onEnterBuilding(b, l),
              onExitBuilding: () => callbacksRef.current.onExitBuilding(),
              onTalkNpc: (p) => callbacksRef.current.onTalkNpc(p),
              onInspectClue: (id) => callbacksRef.current.onInspectClue(id),
              onDialogueUpdate: (v) => callbacksRef.current.onDialogueUpdate(v),
              onDialogueOutcome: (res, id, pid) => callbacksRef.current.onDialogueOutcome(res, id, pid),
              onChunkChanged: (c) => callbacksRef.current.onChunkChanged(c),
              onPauseToggle: () => callbacksRef.current.onPauseToggle(),
              onMapToggle: () => callbacksRef.current.onMapToggle(),
              onTimeSync: (m) => callbacksRef.current.onTimeSync(m),
              onCameraModeSync: (mode) => callbacksRef.current.onCameraModeSync(mode),
              onRendererError: (msg) => setRendererError(msg),
              onInputDeviceChange: (status) => {
                setInputDevice(status);
                showToast(status.gamepadConnected ? `Controller connected: ${status.gamepadName ?? 'Gamepad'}` : 'Controller disconnected');
              },
              onCapabilitiesDetected: (info) => setCapabilities(info),
            }
          );
          if (cancelled) {
            engine.dispose();
            engine = null;
            return;
          }
          engineRef.current = engine;
          engine.setStreamingCandidates(ALL_CHUNKS_LIST);
          setCapabilities(engine.getRendererCapabilities());
          setInputDevice(engine.getInputDeviceStatus());
          const initialMode =
            new URLSearchParams(window.location.search).get('autostart') === '1' ? 'playing' : 'title';
          engine.setMode(initialMode);
          setEngineReady(true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to initialize 3D WebGL renderer.';
          setRendererError(`3D Renderer Error: ${msg}`);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Unable to load the 3D game engine.';
        setRendererError(`3D Engine Load Error: ${msg}`);
      });

    return () => {
      cancelled = true;
      engine?.dispose();
      engineRef.current = null;
      setEngineReady(false);
    };
    // Intentionally mounted once so HUD state updates never recreate the WebGL context
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const openOverlay = useCallback(
    (target: AppScreen) => {
      if (screen !== target) {
        if (screen === 'main-menu' || screen === 'playing' || screen === 'paused') {
          returnScreenRef.current = screen;
        }
      }
      setScreen(target);
    },
    [screen]
  );

  const closeOverlay = useCallback(() => {
    setScreen(returnScreenRef.current === 'main-menu' && !inGameSession ? 'main-menu' : 'playing');
  }, [inGameSession]);

  const handleNewGame = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    engineRef.current?.loadChunk(LONDON_CHUNK);
    setInGameSession(true);
    setScreen('playing');
    setMissions((prev) => completeMissionTrigger(prev, 'arrive-chunk', LONDON_CHUNK.chunkId));
    showToast('Deployed to Whitehall, London');
  }, [showToast]);

  const handleSaveSlot = useCallback(
    async (slotNumber: number) => {
      const snap = engineRef.current?.getSnapshotState();
      if (!snap) {
        showToast('Save failed: world engine not ready');
        return;
      }
      const chunk = getChunkById(snap.chunkId);
      const npcMemory: SaveSlotPayload['npcMemory'] = {};
      npcs.forEach((n) => {
        npcMemory[n.id] = { encounters: n.encounters, trustScore: n.trustScore, notes: n.memoryNotes };
      });
      const payload: SaveSlotPayload = {
        schemaVersion: '1.0.0',
        slotNumber,
        label: hud.insideBuildingName ?? chunk.displayName,
        savedAt: new Date().toISOString(),
        regionId: chunk.regionId,
        chunkId: chunk.chunkId,
        position: { x: snap.x, y: snap.y, z: snap.z },
        yaw: snap.yaw,
        pitch: snap.pitch,
        cameraMode: snap.cameraMode,
        interiorBuildingId: snap.interiorBuildingId,
        gameTimeMinutes: snap.gameTimeMinutes,
        weather: snap.weather,
        discoveredBuildingIds,
        missions: missions.map((m) => ({ id: m.id, status: m.status, objectives: m.objectives, selectedChoiceId: m.selectedChoiceId })),
        journal,
        investigation,
        bookmarks,
        npcMemory,
        npcSimulation: engineRef.current?.exportNpcSimulationRecords(),
        vehicles: engineRef.current?.exportVehicleRecords(),
      };
      const res = await saveSlotAsync(payload);
      setLocalStorageBackend(res.storage);
      if (res.ok) {
        setSaves(res.saves);
        showToast(
          `Saved to Slot ${slotNumber} (${res.storage === 'indexeddb' ? 'IndexedDB' : 'localStorage'})`
        );
      } else {
        showToast(`Local save failed: ${res.error ?? 'unknown error'}`);
      }
    },
    [bookmarks, discoveredBuildingIds, hud.insideBuildingName, investigation, journal, missions, npcs, showToast]
  );

  const handleDeleteLocalSlot = useCallback(
    async (slotNumber: number) => {
      const res = await deleteSlotAsync(slotNumber);
      setLocalStorageBackend(res.storage);
      if (res.ok) {
        setSaves(res.saves);
        showToast(`Deleted local Slot ${slotNumber}`);
      } else {
        showToast(`Delete failed: ${res.error ?? 'unknown error'}`);
      }
    },
    [showToast]
  );

  const handleLoadSlot = useCallback(
    (slot: SaveSlotPayload) => {
      const chunk = getChunkById(slot.chunkId);
      setScreen('loading');
      engineRef.current?.loadChunk(chunk);
      engineRef.current?.restoreSnapshotState({
        chunkId: slot.chunkId,
        x: slot.position.x,
        y: slot.position.y,
        z: slot.position.z,
        yaw: slot.yaw,
        pitch: slot.pitch,
        cameraMode: slot.cameraMode,
        interiorBuildingId: slot.interiorBuildingId,
        gameTimeMinutes: slot.gameTimeMinutes,
        weather: slot.weather,
      });
      if (slot.discoveredBuildingIds) setDiscoveredBuildingIds(slot.discoveredBuildingIds);
      if (slot.journal) setJournal(slot.journal);
      if (slot.investigation) setInvestigation(slot.investigation);
      else setInvestigation(createInitialInvestigationState());
      if (slot.bookmarks) setBookmarks(slot.bookmarks);
      if (slot.missions) {
        setMissions((prev) =>
          prev.map((m) => {
            const saved = slot.missions.find((sm) => sm.id === m.id);
            if (!saved) return m;
            const savedObjectives = Array.isArray(saved.objectives) ? saved.objectives : [];
            return {
              ...m,
              status: saved.status,
              selectedChoiceId: saved.selectedChoiceId,
              objectives: m.objectives.map((objective) => ({
                ...objective,
                completed: savedObjectives.find((item) => item.id === objective.id)?.completed ?? objective.completed,
              })),
            };
          })
        );
      }
      engineRef.current?.importNpcSimulationRecords(slot.npcSimulation, slot.npcMemory);
      engineRef.current?.importVehicleRecords(slot.vehicles);
      if (slot.npcMemory) {
        setNpcs((prev) =>
          prev.map((n) => {
            const mem = slot.npcMemory[n.id];
            return mem
              ? {
                  ...n,
                  encounters: mem.encounters,
                  trustScore: mem.trustScore,
                  memoryNotes: Array.isArray(mem.notes) ? mem.notes : n.memoryNotes,
                }
              : n;
          })
        );
      }
      setSettings((prev) => ({
        ...prev,
        cameraMode: slot.cameraMode,
        gameTimeMinutes: slot.gameTimeMinutes,
        weather: slot.weather,
      }));
      setInGameSession(true);
      setScreen('playing');
      showToast(`Loaded Slot ${slot.slotNumber}: ${slot.label}`);
    },
    [showToast]
  );

  const handleDeployChunk = useCallback(
    (chunkId: string) => {
      const chunk = getChunkById(chunkId);
      setScreen('loading');
      engineRef.current?.loadChunk(chunk);
      setInGameSession(true);
      setScreen('playing');
      showToast(`Deployed to ${chunk.displayName}`);
    },
    [showToast]
  );

  const handleDeploySettlement = useCallback(
    async (settlement: WorldSectorLocation) => {
      setScreen('loading');
      showToast(`Fetching real OpenStreetMap data around ${settlement.name}…`);
      try {
        const chunk = await fetchSettlementWorldChunk(settlement);
        if (!engineRef.current) throw new Error('World engine is not ready.');
        engineRef.current.loadChunk(chunk);
        setMissions((prev) => completeMissionTrigger(prev, 'arrive-chunk', chunk.chunkId));
        setInGameSession(true);
        setScreen('playing');
        showToast(`Loaded live OSM sector: ${chunk.displayName} · ${chunk.counts.buildings} buildings · ${chunk.counts.roads} roads`);
      } catch (error) {
        setScreen('world-map');
        showToast(error instanceof Error ? error.message : 'Live OpenStreetMap sector could not be loaded.');
      }
    },
    [showToast]
  );

  const handleSyncCloudSlot = useCallback(
    async (slot: SaveSlotPayload) => {
      const existing = cloudSaves.find((c) => c.slot_number === slot.slotNumber);
      const res = await pushCloudSave(slot, existing?.version ?? null);
      if (res.ok) {
        const refreshed = await listCloudSaves();
        if (refreshed) setCloudSaves(refreshed);
        showToast(
          backendHealth.environment === 'local'
            ? `Synced Slot ${slot.slotNumber} to Local D1 (v${res.version})`
            : `Synced Slot ${slot.slotNumber} to Cloudflare D1 (v${res.version})`
        );
      } else if (res.conflict) {
        showToast(`Cloud conflict on Slot ${slot.slotNumber} (server v${res.currentVersion ?? '?'})`);
      } else {
        showToast(`Cloud sync unavailable: ${res.error}`);
      }
    },
    [backendHealth.environment, cloudSaves, showToast]
  );

  const handleDeleteCloudSlot = useCallback(
    async (slotId: string) => {
      const ok = await deleteCloudSave(slotId);
      if (ok) {
        setCloudSaves((prev) => prev.filter((c) => c.slot_id !== slotId));
        showToast('Cloud save deleted');
      } else {
        showToast('Failed to delete cloud save');
      }
    },
    [showToast]
  );

  const handleUpdateMissionStatus = useCallback(
    (missionId: string, status: MissionStatus) => {
      setMissions((prev) => {
        const next = transitionMissionStatus(prev, missionId, status);
        return status === 'active'
          ? completeMissionTrigger(next, 'arrive-chunk', hud.chunkId)
          : next;
      });
      showToast(status === 'active' ? 'Chapter accepted — briefing added to active file' : `Mission marked as ${status}`);
    },
    [hud.chunkId, showToast]
  );

  const handleSelectMissionChoice = useCallback((missionId: string, choiceId: string) => {
    setMissions((prev) => selectMissionChoice(prev, missionId, choiceId));
    showToast('Final decision recorded in the campaign file');
  }, [showToast]);

  const handleInspectEvidence = useCallback((id: string) => {
    setInvestigation((prev) => inspectEvidence(prev, id));
  }, []);

  const handleCollectEvidence = useCallback((id: string) => {
    const clue = EVIDENCE_CATALOGUE.find((item) => item.id === id);
    if (!clue) return;
    setInvestigation((prev) => collectEvidence(prev, id));
    setMissions((prev) => completeMissionTrigger(prev, 'collect-evidence', id));
    setJournal((prev) => prev.some((entry) => entry.id === `evidence-${id}`) ? prev : [{
      id: `evidence-${id}`, kind: 'discovery', title: `Evidence secured: ${clue.title}`,
      subtitle: clue.location, body: clue.summary, timestamp: new Date().toISOString(),
    }, ...prev]);
    showToast(`Evidence secured: ${clue.title}`);
  }, [showToast]);

  const handleConnectEvidence = useCallback((from: string, to: string, note: string) => {
    setInvestigation((prev) => connectEvidence(prev, from, to, note));
    showToast('Evidence relationship recorded');
  }, [showToast]);

  const handleSolvePuzzle = useCallback((puzzleId: string, answerId: string) => {
    const puzzle = INVESTIGATION_PUZZLES.find((item) => item.id === puzzleId);
    if (!puzzle) return;
    const result = solveInvestigationPuzzle(investigation, puzzleId, answerId);
    if (!result.correct) { showToast('Deduction not supported by the records'); return; }
    setInvestigation(result.state);
    setMissions((prev) => completeMissionTrigger(prev, 'solve-puzzle', puzzleId));
    setJournal((prev) => prev.some((entry) => entry.id === `puzzle-${puzzleId}`) ? prev : [{
      id: `puzzle-${puzzleId}`, kind: 'event', title: `Analysis solved: ${puzzle.title}`,
      subtitle: 'Investigation deduction', body: result.explanation, timestamp: new Date().toISOString(),
    }, ...prev]);
    showToast('Analysis verified — mission progress updated');
  }, [investigation, showToast]);

  const handleAddNote = useCallback((title: string, body: string) => {
    setJournal((prev) => [
      {
        id: `note-${Date.now()}`,
        kind: 'note',
        title,
        subtitle: hud.locationLabel,
        body,
        timestamp: new Date().toISOString(),
        chunkId: hud.chunkId,
      },
      ...prev,
    ]);
    showToast('Journal note saved');
  }, [hud.chunkId, hud.locationLabel, showToast]);

  const latestSave = saves.length > 0 ? [...saves].sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0] : null;
  const activeMission = missions.find((m) => m.status === 'active') ?? null;
  const incomingCount = missions.filter((mission) =>
    mission.status === 'incoming' && isMissionUnlocked(mission, missions)
  ).length;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#08090B]">
      {/* Isolated Three.js WebGL Mount Container — never torn down by React state updates */}
      <div
        ref={canvasMountRef}
        data-testid="atlas-3d-canvas"
        className="fixed inset-0 z-0 w-full h-full"
      />

      {/* Gate interactive screens until the asynchronously loaded WebGL engine is ready. */}
      {!engineReady && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#08090B]/94 text-[#F1ECE2]"
        >
          <div className="max-w-lg px-6 text-center">
            <div className="text-[11px] tracking-[0.26em] text-[#C6A667] uppercase">Project Atlas</div>
            <div className="mt-3 text-2xl font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              {rendererError ? 'Renderer unavailable' : 'Preparing the game world…'}
            </div>
            {rendererError && <p className="mt-3 text-sm text-[#C8C2B8]">{rendererError}</p>}
          </div>
        </div>
      )}

      {/* Loading transition state */}
      {screen === 'loading' && engineReady && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#08090B]/92 text-[#F1ECE2]"
        >
          <div className="text-center">
            <div className="text-[11px] tracking-[0.26em] text-[#C6A667] uppercase">Deploying</div>
            <div className="mt-2 text-2xl font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              Loading Sector…
            </div>
          </div>
        </div>
      )}

      {/* Active Gameplay HUD & Pause */}
      {engineReady && (screen === 'playing' || screen === 'paused') && (
        <InGameHud
          hud={hud}
          activeMission={activeMission}
          incomingCount={incomingCount}
          paused={screen === 'paused'}
          subtitlesEnabled={settings.subtitlesEnabled}
          touchControlsEnabled={settings.touchControlsEnabled}
          activeDialogue={activeDialogue}
          dialogueSession={dialogueSession}
          statusBanner={statusBanner}
          interiorDisclaimer={interiorDisclaimer}
          interactKeyLabel={formatKeyCode(settings.keyBindings.interact)}
          rendererError={rendererError}
          onDismissDialogue={() => engineRef.current?.endDialogue()}
          onSelectDialogueChoice={(choiceId) => engineRef.current?.selectDialogueChoice(choiceId)}
          onInteract={() => engineRef.current?.triggerInteract()}
          onToggleCamera={() => {
            const next = engineRef.current?.toggleCameraMode();
            if (next) setSettings((prev) => ({ ...prev, cameraMode: next }));
          }}
          onOpenScreen={openOverlay}
          onResume={() => setScreen('playing')}
          onSaveQuick={() => {
            void handleSaveSlot(1);
          }}
          onReturnToTitle={() => {
            setInGameSession(false);
            setActiveDialogue(null);
            setScreen('main-menu');
          }}
          onVirtualMove={(dx, dz) => engineRef.current?.setVirtualMove(dx, dz)}
          onVirtualLook={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
          onToggleVehicleLights={() => engineRef.current?.togglePlayerVehicleLights()}
          onToggleVehicleIndicator={(side) => engineRef.current?.togglePlayerVehicleIndicator(side)}
          onCustomizeVehicle={(patch) => engineRef.current?.customizePlayerVehicle(patch)}
        />
      )}

      {/* Main Menu */}
      {engineReady && screen === 'main-menu' && (
        <MainMenu
          latestSave={latestSave}
          incomingMissionCount={incomingCount}
          onNewGame={handleNewGame}
          onContinue={() => latestSave && handleLoadSlot(latestSave)}
          onNavigate={openOverlay}
          onScrollProgress={(progress) => engineRef.current?.setTitleMenuProgress(progress)}
        />
      )}

      {/* Full World Map (MapLibre GL JS) */}
      {screen === 'world-map' && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-[#08090B]/90 text-[#F1ECE2]">Loading atlas map…</div>}>
          <WorldMapPanel
          activeChunkId={hud.chunkId}
          playerLat={hud.lat}
          playerLon={hud.lon}
          loadedChunkIds={engineRef.current?.getLoadedChunkIds() ?? [hud.chunkId]}
          streamStates={engineRef.current?.getStreamStates() ?? {}}
          bookmarks={bookmarks}
          onAddBookmark={(bm) => {
            setBookmarks((prev) => [bm, ...prev]);
            showToast(`Bookmarked ${bm.label}`);
          }}
          onDeployChunk={handleDeployChunk}
          onDeploySettlement={handleDeploySettlement}
          onClose={closeOverlay}
          />
        </Suspense>
      )}

      {screen === 'missions' && (
        <Suspense fallback={null}>
        <MissionPanel
          missions={missions}
          onUpdateStatus={handleUpdateMissionStatus}
          onSelectChoice={handleSelectMissionChoice}
          onDeployToMission={handleDeployChunk}
          onClose={closeOverlay}
        />
        </Suspense>
      )}

      {screen === 'investigation' && (
        <Suspense fallback={null}>
          <InvestigationPanel
            missions={missions}
            journal={journal}
            investigation={investigation}
            selectedClueId={activeClueId}
            onInspect={handleInspectEvidence}
            onCollect={handleCollectEvidence}
            onConnect={handleConnectEvidence}
            onSolve={handleSolvePuzzle}
            onClose={closeOverlay}
          />
        </Suspense>
      )}

      {screen === 'journal' && (
        <Suspense fallback={null}>
        <JournalPanel
          entries={journal}
          npcs={npcs}
          onAddNote={handleAddNote}
          onClose={closeOverlay}
        />
        </Suspense>
      )}

      {screen === 'player' && (
        <Suspense fallback={null}>
        <PlayerPanel
          hud={hud}
          saves={saves}
          cloudSaves={cloudSaves}
          backendHealth={backendHealth}
          localStorageBackend={localStorageBackend}
          discoveredCount={discoveredBuildingIds.length}
          telemetry={telemetry}
          onSaveSlot={(num) => {
            void handleSaveSlot(num);
          }}
          onLoadSlot={handleLoadSlot}
          onDeleteLocalSlot={(num) => {
            void handleDeleteLocalSlot(num);
          }}
          onSyncCloudSlot={handleSyncCloudSlot}
          onDeleteCloudSlot={handleDeleteCloudSlot}
          onClose={closeOverlay}
        />
        </Suspense>
      )}

      {screen === 'settings' && (
        <Suspense fallback={null}>
        <SettingsPanel
          settings={settings}
          capabilities={capabilities}
          inputDevice={inputDevice}
          onChange={setSettings}
          onOpenAccessibility={() => openOverlay('accessibility')}
          onClose={closeOverlay}
        />
        </Suspense>
      )}

      {screen === 'accessibility' && (
        <Suspense fallback={null}>
        <AccessibilityPanel
          settings={settings}
          onChange={setSettings}
          onClose={closeOverlay}
        />
        </Suspense>
      )}

      {screen === 'credits' && <CreditsPanel onClose={closeOverlay} />}
    </div>
  );
}
