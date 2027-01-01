import * as THREE from 'three';
import { bindMocapClipsToHumanRig, retarget100StyleBvhClip, retarget100StyleWavingClip } from '../animation/mocapPipeline';
import { CinematicPostProcessing, DynamicReflectionProbe, shouldEnableCinematicPostProcessing } from './CinematicRenderPipeline';
import { createTitleHeroScene, type TitleHeroScene } from './TitleHeroScene';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';
import type {
  CameraMode,
  ChunkLoadState,
  EngineTelemetry,
  GameSettings,
  GraphicsPreset,
  HudSnapshot,
  InputDeviceStatus,
  InteractionPrompt,
  NpcLodTier,
  NpcProfile,
  OsmArea,
  OsmBuilding,
  OsmRoad,
  RendererCapabilitiesInfo,
  StreamChunkState,
  WeatherMode,
  WorldChunkData,
} from '../../shared/types/atlas';
import {
  findCollidingBuilding,
  findCollidingBuildingIndexed,
  findNearestEnterableBuilding,
  latLonToLocal,
  localToLatLon,
  resolveBuildingExitPoint,
  resolveOpenSpawnPoint,
} from '../../geospatial/transforms';
import {
  deduplicateByOsmId,
  findAdjacentChunks,
  reprojectChunkToOrigin,
} from '../../geospatial/streaming';
import { polygonBounds2D, SpatialHashGrid } from '../../geospatial/spatialIndex';
import { RoadNavigationGraph } from '../../geospatial/roadGraph';
import {
  ChunkStreamManager,
  getPlatformStreamingBudget,
} from '../../geospatial/chunkStreamManager';
import { findNearbyInvestigationClue, generateInteriorLayout, shouldRenderInteriorFeatureWindow, type InteriorLayout, type InteriorProp } from '../interiors/templates';
import { findNearestInteriorElevator, interactWithNearestInteriorElevator, updateInteriorElevators } from '../interiors/elevatorController';
import { createWorldMaterialLibrary, type WorldMaterialLibrary } from '../world/materials';
import { createSkyDome, type SkyDomeController } from '../world/skyAtmosphere';
import { buildLondonEnvironment, type LondonEnvironmentController } from '../world/londonEnvironment';
import { createCityIrradianceVolume, type CityIrradianceVolume } from './ProbeIrradianceVolume';
import { buildBuildingsForChunk, selectNearestBuildingVisualRecords, type BuildingVisualRecord } from '../world/buildingGenerator';
import { buildStreetEnvironmentForChunk, updateStreetSteam, updateStreetPuddles, updateStreetTrafficSignals, type StreetSteamSystem } from '../world/streetEnvironment';
import { buildTerrainForChunk } from '../world/terrainGenerator';
import { advanceGameTimeMinutes, computeAtmosphereState, resolveAutoGraphicsPreset, resolveEffectiveGraphics } from '../world/graphicsConfig';
import { getCityNpcName } from '../world/cityIdentity';
import { AssetPipeline } from '../assets/assetPipeline';
import {
  type ArticulatedHuman,
  type HumanAnimationState,
  createHumanRig,
  disposeHumanRig,
  sampleSpeechBoundaryViseme,
  sampleTextViseme,
  updateHumanRigAnimation,
  solveTwoBoneArmIK,
} from '../world/models';
import {
  PLAYER_PRIMARY_VEHICLE_ID,
  VehicleRegistryManager,
} from '../vehicle/vehicleManager';
import {
  applyCustomizationToRig,
  type ArticulatedVehicleRig,
  createArticulatedVehicleRig,
  createFarVehicleVisual,
  disposeFarVehicleVisual,
  disposeVehicleRig,
  setDriverDoorOpen,
  syncFarVehicleVisual,
  syncVehicleRigVisuals,
} from '../vehicle/vehicleModels';
import { createParkedVehiclesForChunk, VehicleTrafficController } from '../vehicle/vehicleNavigation';
import { VehicleWorldSpatialIndex } from '../vehicle/roadSurface';
import { VehicleSurfaceEffects } from '../vehicle/vehicleSurfaceEffects';
import {
  checkVehicleBuildingCollision,
  stepVehiclePhysics,
} from '../vehicle/vehiclePhysics';
import type {
  PersistedVehicleRecord,
  VehicleCustomizationConfig,
  VehicleEntityState,
} from '../vehicle/vehicleTypes';
import { AtlasAudioManager } from '../audio/audioManager';
import { UnifiedInputManager } from '../input/inputManager';
import { resolveScheduleBlock, type NpcScheduleBlock } from '../npc/scheduleTypes';
import {
  NpcSimulationController,
  findCollidingPedestrianObstacleIndexed,
  getRegionNpcGreeting,
} from '../npc/npcBrain';
import { NpcDestinationRegistry } from '../npc/npcDestinations';
import {
  NpcDialogueEngine,
  type DialogueChoiceExecutionResult,
} from '../npc/npcDialogue';
import { NpcEventBus } from '../npc/npcEvents';
import { NpcMemoryStore } from '../npc/npcMemory';
import type {
  NpcDialogueSessionView,
  NpcEntityState,
  NpcPersistedRecord,
  PedestrianObstacle,
} from '../npc/npcTypes';
import type { WorldDataProvider } from '../../geospatial/worldDataProvider';

export interface NpcDensityConfig {
  maxAmbientNpcsPerChunk: number;
}

const DEFAULT_NPC_DENSITY: NpcDensityConfig = {
  maxAmbientNpcsPerChunk: 8,
};

interface ChunkOwnedOsmIds {
  buildings: number[];
  roads: number[];
  railways: number[];
  greenAreas: number[];
  waterAreas: number[];
}

interface ActiveNpc {
  id: string;
  name: string;
  role: string;
  profileId?: string;
  greeting: string;
  rig: ArticulatedHuman;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  waypoints: Array<[number, number]>;
  waypointIdx: number;
  pose: 'walk' | 'stand' | 'sit';
  lod: NpcLodTier;
  walkPhase: number;
  visualRoot?: THREE.Group;
  populationVisible?: boolean;
  animationUpdateAccum?: number;
}

export interface AtlasEngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onTelemetry: (t: EngineTelemetry) => void;
  onEnterBuilding: (building: OsmBuilding, layout: InteriorLayout) => void;
  onExitBuilding: () => void;
  onTalkNpc: (payload: { npcId: string; name: string; role: string; greeting: string; profileId?: string }) => void;
  onInspectClue?: (clueId: string) => void;
  onDialogueUpdate?: (view: NpcDialogueSessionView | null) => void;
  onDialogueOutcome?: (result: DialogueChoiceExecutionResult, npcId: string, profileId?: string) => void;
  onChunkChanged: (chunk: WorldChunkData) => void;
  onPauseToggle: () => void;
  onMapToggle: () => void;
  onTimeSync: (minutes: number) => void;
  onCameraModeSync?: (mode: CameraMode) => void;
  onRendererError?: (message: string | null) => void;
  onInputDeviceChange?: (status: InputDeviceStatus) => void;
  onCapabilitiesDetected?: (info: RendererCapabilitiesInfo) => void;
}

export interface EngineSnapshotState {
  chunkId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  cameraMode: CameraMode;
  interiorBuildingId: string | null;
  gameTimeMinutes: number;
  weather: WeatherMode;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class AtlasEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private postProcessing: CinematicPostProcessing | null = null;
  private reflectionProbe: DynamicReflectionProbe | null = null;
  private irradianceVolume: CityIrradianceVolume | null = null;
  private reflectionProbeAccum = 0;
  private reflectionProbeIntervalSec = 5;
  private reflectionsEnabled = false;
  private materials: WorldMaterialLibrary;
  private sharedMaterials = new Set<THREE.Material>();
  private sharedGeometries = new Set<THREE.BufferGeometry>();
  private highDetailCharacterTemplates: THREE.Object3D[] = [];
  private highDetailCharacterAnimationClips: THREE.AnimationClip[][] = [];
  private farCharacterAnimationMixers = new Map<string, {
    root: THREE.Object3D;
    mixer: THREE.AnimationMixer;
    actions: Map<string, THREE.AnimationAction>;
    activeAction: THREE.AnimationAction | null;
  }>();
  private highDetailLondonBusTemplate: THREE.Object3D | null = null;
  private highDetailBuildingTemplate: THREE.Object3D | null = null;
  private highDetailResidentialTemplate: THREE.Object3D | null = null;
  private highDetailOfficeTemplate: THREE.Object3D | null = null;
  private highDetailRetailTemplate: THREE.Object3D | null = null;
  private highDetailLondonLandmarkTemplate: THREE.Object3D | null = null;
  private highDetailLondonEyeTemplate: THREE.Object3D | null = null;
  private highDetailBuckinghamTemplate: THREE.Object3D | null = null;
  private highDetailVauxhallTemplate: THREE.Object3D | null = null;
  private highDetailThamesBoatTemplate: THREE.Object3D | null = null;
  private highDetailWestminsterTemplate: THREE.Object3D | null = null;
  private highDetailWestminsterAbbeyTemplate: THREE.Object3D | null = null;
  private highDetailNationalGalleryTemplate: THREE.Object3D | null = null;
  private highDetailTowerBridgeTemplate: THREE.Object3D | null = null;
  private highDetailHotelRoomTemplate: THREE.Object3D | null = null;
  private highDetailHotelLobbyTemplate: THREE.Object3D | null = null;
  private highDetailRestaurantDiningTemplate: THREE.Object3D | null = null;
  private highDetailUndergroundStationTemplate: THREE.Object3D | null = null;
  private highDetailSafehouseControlWallTemplate: THREE.Object3D | null = null;
  private highDetailOfficeInteriorTemplate: THREE.Object3D | null = null;
  private highDetailPrivateLoungeTemplate: THREE.Object3D | null = null;
  private highDetailStreetLampTemplate: THREE.Object3D | null = null;
  private highDetailParkBenchTemplate: THREE.Object3D | null = null;
  private activeInteriorHotelVisual: THREE.Group | null = null;
  private activeInteriorHotelLobbyVisual: THREE.Group | null = null;
  private activeInteriorRestaurantVisual: THREE.Group | null = null;
  private activeInteriorUndergroundVisual: THREE.Group | null = null;
  private activeInteriorSafehouseVisual: THREE.Group | null = null;
  private activeInteriorOfficeVisual: THREE.Group | null = null;
  private activeInteriorPrivateLoungeVisual: THREE.Group | null = null;
  private streetVisualBatches: Array<{
    chunkGroup: THREE.Group;
    streetGroup: THREE.Group;
    lamps: Array<{ x: number; z: number; yaw: number }>;
    benches: Array<{ x: number; z: number; yaw: number }>;
    pedestrianObstacles: PedestrianObstacle[];
    steam: StreetSteamSystem | null;
    lampsAttached: boolean;
    benchesAttached: boolean;
  }> = [];
  private buildingVisualBatches: Array<{
    chunkGroup: THREE.Group;
    entries: Array<{ record: BuildingVisualRecord; visual: THREE.Group | null }>;
  }> = [];
  private buildingLodAccum = 0;
  private npcSimulationAccum = 0;
  private trafficSimulationAccum = 0;
  private streetSignalAccum = 0;
  private steamUpdateAccum = 0;
  private vehicleEffectsAccum = 0;
  private weatherUpdateAccum = 0;
  private interactionRefreshAccum = 0;
  private atmosphereUpdateAccum = 0;
  private currentEffectiveGraphicsPreset: Exclude<GraphicsPreset, 'AUTO'> = 'LOW';
  private farVehicleVisuals = new Map<string, THREE.Group>();
  private skyDome: SkyDomeController;
  private londonEnvironment: LondonEnvironmentController | null = null;
  private assetPipeline: AssetPipeline;
  private audio: AtlasAudioManager;
  private input: UnifiedInputManager;
  private callbacks: AtlasEngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private capabilities: RendererCapabilitiesInfo;
  private contextLost = false;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private interiorLightA: THREE.PointLight;
  private interiorLightB: THREE.PointLight;
  private fog: THREE.FogExp2;

  private exteriorGroup = new THREE.Group();
  private interiorGroup = new THREE.Group();
  private weatherPoints: THREE.Points | null = null;
  private rainLines: THREE.LineSegments | null = null;
  private rainVelocities: Float32Array | null = null;
  private streetLampLights: THREE.PointLight[] = [];
  private detailObjects: THREE.Object3D[] = [];
  private elapsedSec = 0;
  private currentWetness = 0.25;
  private currentLampLightIntensity = 18;
  private lastRainMode: 'none' | 'rain' | 'mist' = 'none';

  private mocapAnimationClips: Partial<Record<'idle' | 'walk' | 'run' | 'greet', THREE.AnimationClip>> = {};
  private mocapLoadStarted = false;
  private playerRig: ArticulatedHuman;
  private vehicleLayerGroup = new THREE.Group();
  private vehicleRegistry = new VehicleRegistryManager();
  private trafficController = new VehicleTrafficController(14);
  private vehicleRigs = new Map<string, ArticulatedVehicleRig>();
  private vehicleSurfaceEffects: VehicleSurfaceEffects | null = null;
  private indicatorBlinkAccum = 0;
  private dialogueCameraElapsed = 0;
  private dialogueSpeechUntilSec = 0;
  private dialogueSpeechStartedAtSec = 0;
  private dialogueSpeechText = '';
  private dialogueSpeechAudioActive = false;
  private dialogueSpeechNpcId: string | null = null;
  private dialogueSpeechBoundaryCount = 0;
  private dialogueSpeechBoundaryIndex = 0;
  private dialogueSpeechBoundaryAtSec = 0;
  private playerGestureUntilSec = 0;
  private readonly playerDebugEnabled = typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debugPlayer') === '1';
  private playerDebugRefreshAccum = 0;
  private playerLocomotionTransitionUntilSec = 0;
  private vehicleDoorInteraction: { vehicleId: string; elapsed: number; entered: boolean } | null = null;
  private smokeSourceAccum = 0;

  private activeChunk: WorldChunkData;
  private worldOrigin: { lat: number; lon: number };
  private streamingCandidates: WorldChunkData[] = [];
  private worldDataProvider: WorldDataProvider | null = null;
  private providerAbort: AbortController | null = null;
  private npcDensity: NpcDensityConfig = { ...DEFAULT_NPC_DENSITY };
  private chunkStates = new Map<string, ChunkLoadState>();
  private loadedChunkIds = new Set<string>();
  private loadedChunkGroups = new Map<string, THREE.Group>();
  private streamedBuildingsByChunk = new Map<string, OsmBuilding[]>();
  private streamedRoadsByChunk = new Map<string, WorldChunkData['roads']>();
  private streamedWaterAreasByChunk = new Map<string, OsmArea[]>();
  private londonCollisionWaterAreas: OsmArea[] = [];
  private streamedSurfaceRoads: OsmRoad[] = [];
  private streamedSurfaceWaterAreas: OsmArea[] = [];
  private vehicleWorldIndex = new VehicleWorldSpatialIndex(32);
  private roadSurfaceRefreshAccum = 0;
  private ownedOsmIdsByChunk = new Map<string, ChunkOwnedOsmIds>();
  private renderedBuildingOsmIds = new Set<number>();
  private renderedRoadOsmIds = new Set<number>();
  private renderedRailOsmIds = new Set<number>();
  private renderedGreenOsmIds = new Set<number>();
  private renderedWaterOsmIds = new Set<number>();
  private allStreamedBuildings: OsmBuilding[] = [];
  private buildingGrid = new SpatialHashGrid<OsmBuilding>(36);
  private pedestrianObstacleGrid = new SpatialHashGrid<PedestrianObstacle>(18);
  private roadGraph = new RoadNavigationGraph();
  private streamManager: ChunkStreamManager;
  private streamCheckAccum = 0;
  private npcMemoryStore = new NpcMemoryStore();
  private npcEventBus = new NpcEventBus();
  private npcDestinationRegistry = new NpcDestinationRegistry();
  private npcDialogueEngine: NpcDialogueEngine;
  private npcSim = new NpcSimulationController();
  private npcPopCheckAccum = 0;
  private parkedTrafficRefreshAccum = 0;
  private activeDialogueNpcId: string | null = null;
  private exteriorNpcs: ActiveNpc[] = [];
  private interiorNpcs: ActiveNpc[] = [];
  private activeInterior: { building: OsmBuilding; layout: InteriorLayout; returnX: number; returnZ: number } | null = null;
  private entranceMarkers: THREE.Mesh[] = [];
  private lastEmittedInteractKey = '';

  private player = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    yaw: 0,
    pitch: 0.14,
    walkPhase: 0,
    stepAccum: 0,
    moving: false,
  };

  private camPos = new THREE.Vector3(0, 6, 12);
  private camLook = new THREE.Vector3(0, 1.5, 0);
  private mode: 'title' | 'playing' | 'paused' = 'title';
  private titleHeroScene: TitleHeroScene;
  private titleMenuProgress = 0;
  private readonly titlePointer = new THREE.Vector2();
  private settings: GameSettings;
  private npcProfiles: NpcProfile[];

  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;
  private frameId = 0;
  private lastTimeMs = 0;
  private hudAccum = 0;
  private telemetryAccum = 0;
  private titleTourTime = 0;
  private frameCounter = 0;
  private fpsAccum = 0;
  private lastFps = 0;
  private currentInteraction: InteractionPrompt | null = null;

  // Scratch vectors to avoid GC inside loop
  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();
  private readonly _vC = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _bgColor = new THREE.Color();
  private readonly _sunColor = new THREE.Color();
  private readonly _hemiSky = new THREE.Color();
  private readonly _hemiGround = new THREE.Color();

  constructor(
    container: HTMLElement,
    initialChunk: WorldChunkData,
    initialSettings: GameSettings,
    npcProfiles: NpcProfile[],
    callbacks: AtlasEngineCallbacks
  ) {
    this.container = container;
    this.activeChunk = initialChunk;
    this.worldOrigin = { lat: initialChunk.origin.lat, lon: initialChunk.origin.lon };
    this.settings = initialSettings;
    this.npcProfiles = npcProfiles;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.audio = new AtlasAudioManager();
    this.npcDialogueEngine = new NpcDialogueEngine(this.npcMemoryStore);
    this.npcSim.bindEvents(this.npcEventBus);
    for (const p of npcProfiles) {
      this.npcMemoryStore.ensureNpc(p.id, p.trustScore, p.encounters);
    }
    this.streamManager = new ChunkStreamManager(
      getPlatformStreamingBudget('browser', initialSettings.viewDistance),
      {
        loadChunkAsync: async (chunkId, signal) => {
          if (signal.aborted || this.disposed) return null;
          if (this.worldDataProvider) {
            const remote = await this.worldDataProvider.getChunkById(chunkId, signal).catch(() => null);
            if (remote) return remote;
          }
          return this.streamingCandidates.find((c) => c.chunkId === chunkId) ?? null;
        },
        onChunkLoaded: (chunk) => {
          if (this.disposed || this.loadedChunkIds.has(chunk.chunkId)) return;
          this.loadAdjacentChunk(chunk);
        },
        onChunkUnload: (chunkId) => {
          if (this.disposed) return;
          this.unloadChunk(chunkId);
        },
        onActiveChunkChanged: (chunkId) => {
          const next = this.streamingCandidates.find((c) => c.chunkId === chunkId);
          if (!next) return;
          this.activeChunk = next;
          this.callbacks.onChunkChanged(next);
          this.emitHudSnapshot();
        },
        onStateChange: (chunkId, state) => {
          const mapped: ChunkLoadState =
            state === 'ACTIVE' || state === 'LOADED'
              ? 'loaded'
              : state === 'LOADING' || state === 'QUEUED'
                ? 'loading'
                : state === 'FAILED'
                  ? 'failed'
                  : 'unloaded';
          this.chunkStates.set(chunkId, mapped);
        },
      }
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && initialSettings.graphicsPreset !== 'AUTO' && initialSettings.graphicsPreset !== 'LOW' && initialSettings.graphicsPreset !== 'MEDIUM',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    container.appendChild(this.renderer.domElement);

    this.capabilities = {
      backend: 'webgl2',
      webGpuSupported: false,
      webGpuAdapterName: null,
      isSoftwareGl: this.isSoftwareGl,
      maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy() || 1,
      maxTextureSize: this.renderer.capabilities.maxTextureSize || 2048,
      contextLost: false,
    };
    void this.probeWebGpuCapability();

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0x161b24, 0.0065);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0x161b24);

    // The title-stage spy and grand tourer share the existing WebGL scene and
    // PMREM environment; no second renderer or duplicate GPU context is created.
    this.titleHeroScene = createTitleHeroScene();
    this.scene.add(this.titleHeroScene.root);

    // Mandatory studio environment map for metallic/glass PBR fidelity (tracked for disposal)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    const aspect = Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.15, 650);

    if (shouldEnableCinematicPostProcessing(window.location.search, this.isSoftwareGl)) {
      try {
        const width = Math.max(1, container.clientWidth);
        const height = Math.max(1, container.clientHeight);
        this.postProcessing = new CinematicPostProcessing(this.renderer, this.scene, this.camera, width, height);
        const effectivePreset = resolveEffectiveGraphics(
          initialSettings,
          {
            isSoftwareGl: this.capabilities.isSoftwareGl,
            maxTextureSize: this.capabilities.maxTextureSize,
            devicePixelRatio: window.devicePixelRatio || 1,
            viewportWidth: width,
            viewportHeight: height,
          },
          this.renderer.capabilities.getMaxAnisotropy() || 1
        ).effectivePreset;
        const reflectionResolution = effectivePreset === 'ULTRA' ? 256 : effectivePreset === 'HIGH' ? 192 : 128;
        this.reflectionProbeIntervalSec = effectivePreset === 'ULTRA' ? 3.5 : 5.0;
        this.reflectionProbe = new DynamicReflectionProbe(this.renderer, this.scene, reflectionResolution);
      } catch {
        this.postProcessing?.dispose();
        this.postProcessing = null;
        this.reflectionProbe?.dispose(this.envRT?.texture ?? null);
        this.reflectionProbe = null;
      }
    }

    // Warm/cool 3-point lighting rig
    this.hemiLight = new THREE.HemisphereLight(0x88a2c4, 0x2a241e, 0.78);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffcf96, 1.85);
    this.sunLight.position.set(85, 95, 55);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 95;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7c9dc7, 0.55);
    this.rimLight.position.set(-70, 50, -80);
    this.scene.add(this.rimLight);

    this.interiorLightA = new THREE.PointLight(0xffdfab, 0, 26, 1.4);
    this.interiorLightB = new THREE.PointLight(0xd9e4f5, 0, 24, 1.6);
    this.scene.add(this.interiorLightA, this.interiorLightB);

    const materialTextureSize =
      initialSettings.textureQuality === 'low'
        ? 256
        : initialSettings.textureQuality === 'medium'
          ? 384
          : initialSettings.graphicsPreset === 'ULTRA'
            ? 1024
            : 512;
    this.materials = createWorldMaterialLibrary(this.renderer, materialTextureSize);
    // Track shared library materials so chunk disposal never frees live reusable materials
    for (const val of Object.values(this.materials)) {
      if (val && typeof val === 'object' && (val as THREE.Material).isMaterial) {
        this.sharedMaterials.add(val as THREE.Material);
      }
    }
    this.assetPipeline = new AssetPipeline();
    void this.preloadPhotorealisticAssets();

    this.skyDome = createSkyDome();
    this.scene.add(this.skyDome.mesh);

    this.playerRig = createHumanRig({
      coatColor: 0x1a1e24,
      trouserColor: 0x111317,
      accentColor: 0xc6a667,
      hairColor: 0x241d17,
      isProtagonist: true,
      contactShadowTex: this.materials.contactShadow,
    });
    this.scene.add(this.playerRig.root);
    void this.load100StyleMocapClips();

    this.scene.add(this.exteriorGroup);
    this.scene.add(this.vehicleLayerGroup);
    this.vehicleSurfaceEffects = new VehicleSurfaceEffects();
    this.scene.add(this.vehicleSurfaceEffects.points);
    this.scene.add(this.interiorGroup);
    this.interiorGroup.visible = false;

    this.input = new UnifiedInputManager(
      this.renderer.domElement,
      {
        keyBindings: initialSettings.keyBindings,
        mouseSensitivity: initialSettings.mouseSensitivity,
        gamepadSensitivity: initialSettings.gamepadSensitivity,
        gamepadDeadzone: initialSettings.gamepadDeadzone,
        invertY: initialSettings.invertY,
      },
      {
        onInteract: () => this.triggerInteract(),
        onCameraToggle: () => this.toggleCameraMode(),
        onMapToggle: () => this.callbacks.onMapToggle(),
        onPauseToggle: () => this.callbacks.onPauseToggle(),
        onJump: () => this.triggerJump(),
        onVehicleLights: () => this.togglePlayerVehicleLights(),
        onVehicleHorn: () => this.triggerVehicleHorn(),
        onVehicleIndicatorLeft: () => this.togglePlayerVehicleIndicator('left'),
        onVehicleIndicatorRight: () => this.togglePlayerVehicleIndicator('right'),
        onDeviceChange: (status) => this.callbacks.onInputDeviceChange?.(status),
        onFirstUserGesture: () => this.audio.unlock(),
      }
    );

    this.buildRainSystem();
    this.loadChunk(initialChunk);
    this.titleHeroScene.root.position.set(this.player.x + 6.5, 0, this.player.z - 1.1);
    this.titleHeroScene.root.visible = true;
    this.applyGraphicsSettings(initialSettings);
    this.updateAtmosphere(initialSettings.gameTimeMinutes, initialSettings.weather);

    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTimeMs = performance.now();
    this.tick();
  }

  private async load100StyleMocapClips(): Promise<void> {
    if (this.mocapLoadStarted) return;
    this.mocapLoadStarted = true;
    try {
      const [walkResponse, idleResponse, runResponse] = await Promise.all([
        fetch(new URL('/mocap/100style/neutral-forward-walk.bvh', window.location.href)),
        fetch(new URL('/mocap/100style/neutral-idle.bvh', window.location.href)),
        fetch(new URL('/mocap/100style/neutral-forward-run.bvh', window.location.href)),
      ]);
      if (!walkResponse.ok || !idleResponse.ok || !runResponse.ok) {
        throw new Error('100STYLE BVH assets returned an HTTP error.');
      }
      const [walkText, idleText, runText] = await Promise.all([
        walkResponse.text(),
        idleResponse.text(),
        runResponse.text(),
      ]);
      const walk = retarget100StyleBvhClip(walkText, this.playerRig, '100style-neutral-walk');
      const idle = retarget100StyleBvhClip(idleText, this.playerRig, '100style-neutral-idle');
      const run = retarget100StyleBvhClip(runText, this.playerRig, '100style-neutral-run');
      let capturedGreeting: THREE.AnimationClip | undefined;
      try {
        const wavingResponse = await fetch(new URL('/mocap/100style/waving-idle.json', window.location.href));
        if (wavingResponse.ok) {
          const wavingText = await wavingResponse.text();
          capturedGreeting = retarget100StyleWavingClip(wavingText, this.playerRig).clip;
        } else {
          console.warn('[100STYLE mocap] Waving keyframe export is unavailable; procedural greeting remains active.');
        }
      } catch (wavingError) {
        console.warn('[100STYLE mocap] Waving retarget failed; procedural greeting remains active.', wavingError);
      }
      if (this.disposed) return;

      this.mocapAnimationClips = {
        walk: walk.clip,
        idle: idle.clip,
        run: run.clip,
        ...(capturedGreeting ? { greet: capturedGreeting } : {}),
      };
      this.apply100StyleMocapToRig(this.playerRig);
      for (const npc of this.exteriorNpcs) this.apply100StyleMocapToRig(npc.rig);
      for (const npc of this.interiorNpcs) this.apply100StyleMocapToRig(npc.rig);
      console.info(
        '[100STYLE mocap] Loaded neutral walk/idle/run recordings' + (capturedGreeting ? ' plus captured waving gesture' : '') + ' and retargeted ' +
        walk.mappedJointCount + ' joints at ' + walk.sourceFrameRate + ' fps.'
      );
    } catch (error) {
      console.warn('[100STYLE mocap] Retargeting unavailable; procedural locomotion remains active.', error);
    }
  }

  private apply100StyleMocapToRig(rig: ArticulatedHuman): void {
    if (!this.mocapAnimationClips.idle && !this.mocapAnimationClips.walk) return;
    bindMocapClipsToHumanRig(rig, this.mocapAnimationClips);
  }

  private startDialogueSpeech(text: string): void {
    this.audio.stopDialogueSpeech();
    this.dialogueSpeechAudioActive = false;
    this.dialogueSpeechNpcId = text.trim() ? this.activeDialogueNpcId : null;
    this.dialogueSpeechBoundaryCount = 0;
    this.dialogueSpeechBoundaryIndex = 0;
    this.dialogueSpeechBoundaryAtSec = this.elapsedSec;
    if (!text.trim()) return;
    this.dialogueSpeechAudioActive = this.audio.speakDialogue(text, {
      onBoundary: ({ charIndex }) => {
        this.dialogueSpeechBoundaryIndex = charIndex;
        this.dialogueSpeechBoundaryAtSec = this.elapsedSec;
        this.dialogueSpeechBoundaryCount++;
      },
      onEnd: () => {
        this.dialogueSpeechAudioActive = false;
        this.dialogueSpeechNpcId = null;
        this.dialogueSpeechUntilSec = Math.min(this.dialogueSpeechUntilSec, this.elapsedSec);
      },
    });
  }

  private getDialogueViseme() {
    if (this.dialogueSpeechAudioActive && this.dialogueSpeechBoundaryCount > 0) {
      return sampleSpeechBoundaryViseme(
        this.dialogueSpeechText,
        this.dialogueSpeechBoundaryIndex,
        Math.max(0, this.elapsedSec - this.dialogueSpeechBoundaryAtSec)
      );
    }
    return sampleTextViseme(
      this.dialogueSpeechText,
      this.elapsedSec - this.dialogueSpeechStartedAtSec,
      this.dialogueSpeechUntilSec - this.dialogueSpeechStartedAtSec
    );
  }

  private async probeWebGpuCapability(): Promise<void> {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ info?: { description?: string; device?: string } } | null> } }).gpu;
      if (!gpu || typeof gpu.requestAdapter !== 'function') {
        this.callbacks.onCapabilitiesDetected?.({ ...this.capabilities });
        return;
      }
      const adapter = await gpu.requestAdapter();
      if (this.disposed) return;
      const adapterLabel = adapter?.info?.description || adapter?.info?.device || null;
      this.capabilities = {
        ...this.capabilities,
        webGpuSupported: Boolean(adapter),
        backend: adapter ? 'webgpu-available-webgl2-active' : 'webgl2',
        webGpuAdapterName: adapterLabel || null,
      };
      this.callbacks.onCapabilitiesDetected?.({ ...this.capabilities });
    } catch {
      if (!this.disposed) {
        this.callbacks.onCapabilitiesDetected?.({ ...this.capabilities });
      }
    }
  }

  public getRendererCapabilities(): RendererCapabilitiesInfo {
    return { ...this.capabilities, contextLost: this.contextLost };
  }

  public getInputDeviceStatus(): InputDeviceStatus {
    return this.input.getDeviceStatus();
  }

  public getChunkStates(): Record<string, ChunkLoadState> {
    return Object.fromEntries(this.chunkStates.entries());
  }

  private buildRainSystem(): void {
    const rainCount = 750;
    const linePos = new Float32Array(rainCount * 6);
    this.rainVelocities = new Float32Array(rainCount);
    for (let i = 0; i < rainCount; i++) {
      const x = (Math.random() - 0.5) * 76;
      const y = Math.random() * 26;
      const z = (Math.random() - 0.5) * 76;
      const streak = 0.85 + Math.random() * 0.65;
      const o = i * 6;
      linePos[o] = x;
      linePos[o + 1] = y;
      linePos[o + 2] = z;
      linePos[o + 3] = x - 0.14;
      linePos[o + 4] = y - streak;
      linePos[o + 5] = z;
      this.rainVelocities[i] = 22 + Math.random() * 10;
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xaec4de,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(lineGeo, lineMat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // Separate soft drifting points used exclusively for mist mode
    const mistCount = 320;
    const mistPos = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      mistPos[i * 3] = (Math.random() - 0.5) * 80;
      mistPos[i * 3 + 1] = Math.random() * 12;
      mistPos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
    const mistMat = new THREE.PointsMaterial({
      color: 0xcfd7e0,
      size: 0.24,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(mistGeo, mistMat);
    this.weatherPoints.visible = false;
    this.scene.add(this.weatherPoints);
  }

  private disposeGroupChildren(group: THREE.Group, preserve?: THREE.Object3D): void {
    const toRemove = [...group.children];
    for (const child of toRemove) {
      if (child === preserve) continue;
      group.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry && !this.sharedGeometries.has(mesh.geometry)) mesh.geometry.dispose();
          const mat = mesh.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => {
              if (m && !this.sharedMaterials.has(m)) m.dispose();
            });
          } else if (mat && !this.sharedMaterials.has(mat)) {
            mat.dispose();
          }
        }
      });
    }
  }

  public setWorldDataProvider(provider: WorldDataProvider): void {
    this.worldDataProvider = provider;
    this.streamAdjacentChunksFromProvider(this.activeChunk).catch(() => {
      // Non-fatal: keep currently loaded chunks active
    });
  }

  public setNpcDensity(config: Partial<NpcDensityConfig>): void {
    if (typeof config.maxAmbientNpcsPerChunk === 'number' && config.maxAmbientNpcsPerChunk >= 0) {
      this.npcDensity.maxAmbientNpcsPerChunk = Math.floor(config.maxAmbientNpcsPerChunk);
    }
  }

  public async streamAdjacentChunksFromProvider(primary: WorldChunkData): Promise<number> {
    if (!this.worldDataProvider) return 0;
    this.providerAbort?.abort();
    const controller = new AbortController();
    this.providerAbort = controller;

    const adj = await this.worldDataProvider.getAdjacentChunks(primary, controller.signal);
    if (controller.signal.aborted || this.disposed || primary.chunkId !== this.activeChunk.chunkId) {
      return 0;
    }

    let added = 0;
    for (const candidate of adj) {
      if (!this.loadedChunkIds.has(candidate.chunkId)) {
        const res = this.loadAdjacentChunk(candidate);
        if (res.buildingsAdded > 0 || this.loadedChunkIds.has(candidate.chunkId)) added++;
      }
    }
    return added;
  }

  public setStreamingCandidates(chunks: WorldChunkData[]): void {
    this.streamingCandidates = chunks;
    this.streamManager.setCatalog(chunks);
    // Automatically attach any overlapping chunks adjacent to the currently active district
    const adj = findAdjacentChunks(this.activeChunk, this.streamingCandidates);
    for (const c of adj) {
      if (!this.loadedChunkIds.has(c.chunkId)) {
        this.loadAdjacentChunk(c);
      }
    }
    this.emitHudSnapshot();
  }

  public getLoadedChunkIds(): string[] {
    return Array.from(this.loadedChunkIds);
  }

  public getStreamStates(): Record<string, StreamChunkState> {
    return this.streamManager.getAllStates();
  }

  public getRoadGraph(): RoadNavigationGraph {
    return this.roadGraph;
  }

  private rebuildVehicleSurfaceMap(): void {
    this.streamedSurfaceRoads = Array.from(this.streamedRoadsByChunk.values()).flat();
    this.streamedSurfaceWaterAreas = [
      ...Array.from(this.streamedWaterAreasByChunk.values()).flat(),
      ...this.londonCollisionWaterAreas,
    ];
    this.vehicleWorldIndex.rebuild(this.streamedSurfaceRoads, this.streamedSurfaceWaterAreas);
  }

  private rebuildStreamedBuildingPool(): void {
    const merged: OsmBuilding[] = [];
    this.buildingGrid.clear();
    for (const list of this.streamedBuildingsByChunk.values()) {
      for (const b of list) {
        merged.push(b);
        if (b.footprint && b.footprint.length >= 3) {
          this.buildingGrid.insert(b, polygonBounds2D(b.footprint, 2));
        }
      }
    }
    this.allStreamedBuildings = merged;
  }

  private rebuildPedestrianObstacleGrid(): void {
    this.pedestrianObstacleGrid.clear();
    for (const batch of this.streetVisualBatches) {
      for (const obstacle of batch.pedestrianObstacles) {
        const radius = Math.max(0.1, obstacle.radius);
        this.pedestrianObstacleGrid.insert(obstacle, {
          minX: obstacle.x - radius,
          minZ: obstacle.z - radius,
          maxX: obstacle.x + radius,
          maxZ: obstacle.z + radius,
        });
      }
    }
  }

  public unloadChunk(chunkId: string): boolean {
    if (chunkId === this.activeChunk.chunkId) return false;
    const grp = this.loadedChunkGroups.get(chunkId);
    if (!grp) return false;
    this.exteriorGroup.remove(grp);
    this.disposeGroupChildren(grp);
    this.streetVisualBatches = this.streetVisualBatches.filter((batch) => batch.chunkGroup !== grp);
    this.rebuildPedestrianObstacleGrid();
    this.buildingVisualBatches = this.buildingVisualBatches.filter((batch) => batch.chunkGroup !== grp);
    this.loadedChunkGroups.delete(chunkId);
    this.loadedChunkIds.delete(chunkId);
    this.streamedBuildingsByChunk.delete(chunkId);
    this.streamedRoadsByChunk.delete(chunkId);
    this.streamedWaterAreasByChunk.delete(chunkId);
    this.rebuildVehicleSurfaceMap();
    this.roadGraph.removeChunk(chunkId);
    this.npcDestinationRegistry.removeChunk(chunkId);
    const removedVehicleIds = this.vehicleRegistry.unloadChunkVehicles(chunkId);
    for (const vid of removedVehicleIds) {
      const rig = this.vehicleRigs.get(vid);
      if (rig) {
        this.vehicleLayerGroup.remove(rig.root);
        disposeVehicleRig(rig);
        this.vehicleRigs.delete(vid);
      }
      const farVisual = this.farVehicleVisuals.get(vid);
      if (farVisual) {
        this.vehicleLayerGroup.remove(farVisual);
        disposeFarVehicleVisual(farVisual);
        this.farVehicleVisuals.delete(vid);
      }
    }

    // Release ONLY osmIds owned by this unloaded chunk so future reloads succeed cleanly
    const owned = this.ownedOsmIdsByChunk.get(chunkId);
    if (owned) {
      owned.buildings.forEach((id) => this.renderedBuildingOsmIds.delete(id));
      owned.roads.forEach((id) => this.renderedRoadOsmIds.delete(id));
      owned.railways.forEach((id) => this.renderedRailOsmIds.delete(id));
      owned.greenAreas.forEach((id) => this.renderedGreenOsmIds.delete(id));
      owned.waterAreas.forEach((id) => this.renderedWaterOsmIds.delete(id));
      this.ownedOsmIdsByChunk.delete(chunkId);
    }

    this.rebuildStreamedBuildingPool();
    this.chunkStates.set(chunkId, 'unloaded');
    this.emitHudSnapshot();
    return true;
  }

  public loadAdjacentChunk(chunk: WorldChunkData): { buildingsAdded: number; duplicatesSkipped: number } {
    if (this.loadedChunkIds.has(chunk.chunkId)) {
      return { buildingsAdded: 0, duplicatesSkipped: 0 };
    }
    this.chunkStates.set(chunk.chunkId, 'loading');
    try {
    const reprojected = reprojectChunkToOrigin(chunk, this.worldOrigin.lat, this.worldOrigin.lon);
    const bDedup = deduplicateByOsmId(reprojected.buildings, this.renderedBuildingOsmIds);
    const rDedup = deduplicateByOsmId(reprojected.roads, this.renderedRoadOsmIds);
    const rlDedup = deduplicateByOsmId(reprojected.railways, this.renderedRailOsmIds);
    const gDedup = deduplicateByOsmId(reprojected.greenAreas, this.renderedGreenOsmIds);
    const wDedup = deduplicateByOsmId(reprojected.waterAreas, this.renderedWaterOsmIds);

    bDedup.unique.forEach((b) => this.renderedBuildingOsmIds.add(b.osmId));
    rDedup.unique.forEach((r) => this.renderedRoadOsmIds.add(r.osmId));
    rlDedup.unique.forEach((rl) => this.renderedRailOsmIds.add(rl.osmId));
    gDedup.unique.forEach((g) => this.renderedGreenOsmIds.add(g.osmId));
    wDedup.unique.forEach((w) => this.renderedWaterOsmIds.add(w.osmId));

    this.ownedOsmIdsByChunk.set(chunk.chunkId, {
      buildings: bDedup.unique.map((b) => b.osmId),
      roads: rDedup.unique.map((r) => r.osmId),
      railways: rlDedup.unique.map((rl) => rl.osmId),
      greenAreas: gDedup.unique.map((g) => g.osmId),
      waterAreas: wDedup.unique.map((w) => w.osmId),
    });

    const chunkGroup = new THREE.Group();
    chunkGroup.name = `stream-chunk-${chunk.chunkId}`;
    this.populateChunkGeometry(
      chunkGroup,
      chunk.regionId,
      bDedup.unique,
      rDedup.unique,
      rlDedup.unique,
      gDedup.unique,
      wDedup.unique,
      false,
      chunk.city,
      undefined
    );
    this.exteriorGroup.add(chunkGroup);
    this.loadedChunkGroups.set(chunk.chunkId, chunkGroup);
    this.loadedChunkIds.add(chunk.chunkId);
    this.chunkStates.set(chunk.chunkId, 'loaded');
    this.streamManager.markLoaded(chunk.chunkId, false);
    this.streamedBuildingsByChunk.set(chunk.chunkId, bDedup.unique);
    this.streamedRoadsByChunk.set(chunk.chunkId, rDedup.unique);
    this.streamedWaterAreasByChunk.set(chunk.chunkId, wDedup.unique);
    this.rebuildVehicleSurfaceMap();
    this.roadGraph.addRoads(rDedup.unique, chunk.chunkId);
    this.npcDestinationRegistry.registerChunk({
      ...chunk,
      buildings: bDedup.unique,
      roads: rDedup.unique,
      railways: rlDedup.unique,
      greenAreas: gDedup.unique,
      waterAreas: wDedup.unique,
      pois: reprojected.pois,
    });
    this.rebuildStreamedBuildingPool();
    this.emitHudSnapshot();

    return {
      buildingsAdded: bDedup.unique.length,
      duplicatesSkipped: bDedup.duplicatesRemoved,
    };
    } catch {
      this.chunkStates.set(chunk.chunkId, 'failed');
      return { buildingsAdded: 0, duplicatesSkipped: 0 };
    }
  }

  private populateChunkGeometry(
    targetGroup: THREE.Group,
    regionId: WorldChunkData['regionId'],
    buildings: OsmBuilding[],
    roads: WorldChunkData['roads'],
    railways: WorldChunkData['railways'],
    greenAreas: WorldChunkData['greenAreas'],
    waterAreas: WorldChunkData['waterAreas'],
    spawnLampLights: boolean,
    cityName: string,
    terrain: WorldChunkData['terrain']
  ): void {
    // Live settlement sectors may carry a real DEM grid. Roads and building
    // plots are flattened in the terrain mesh to keep the existing navigation,
    // collision and door-height systems aligned to the authored street plane.
    if (terrain) {
      const terrainResult = buildTerrainForChunk(
        terrain,
        roads,
        buildings,
        this.materials.grass,
        144
      );
      if (terrainResult) {
        targetGroup.add(terrainResult.group);
        this.detailObjects.push(terrainResult.group);
      }
    }

    // Green parks from real OSM polygons
    for (const area of greenAreas) {
      if (!area.footprint || area.footprint.length < 3) continue;
      const shape = new THREE.Shape();
      area.footprint.forEach(([x, z], idx) => {
        if (idx === 0) shape.moveTo(x, -z);
        else shape.lineTo(x, -z);
      });
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const uv = geo.attributes.uv;
      if (uv) {
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, uv.getX(i) * 0.04, uv.getY(i) * 0.04);
        }
        uv.needsUpdate = true;
      }
      const mesh = new THREE.Mesh(geo, this.materials.grass);
      mesh.position.y = 0.025;
      mesh.receiveShadow = true;
      targetGroup.add(mesh);
    }

    // Water areas (rivers / ponds / lakes) from real OSM data (polygon or waterway ribbon)
    for (const w of waterAreas) {
      if (w.footprint && w.footprint.length >= 3) {
        const wShape = new THREE.Shape();
        w.footprint.forEach(([x, z], idx) => {
          if (idx === 0) wShape.moveTo(x, -z);
          else wShape.lineTo(x, -z);
        });
        wShape.closePath();
        if (w.holes) {
          for (const hole of w.holes) {
            if (hole.length < 3) continue;
            const hp = new THREE.Path();
            hole.forEach(([x, z], idx) => {
              if (idx === 0) hp.moveTo(x, -z);
              else hp.lineTo(x, -z);
            });
            hp.closePath();
            wShape.holes.push(hp);
          }
        }
        const geo = new THREE.ShapeGeometry(wShape);
        geo.rotateX(-Math.PI / 2);
        const wUv = geo.attributes.uv;
        if (wUv) {
          for (let i = 0; i < wUv.count; i++) {
            wUv.setXY(i, wUv.getX(i) * 0.05, wUv.getY(i) * 0.05);
          }
          wUv.needsUpdate = true;
        }
        const wMesh = new THREE.Mesh(geo, this.materials.water);
        wMesh.position.y = 0.032;
        wMesh.receiveShadow = true;
        targetGroup.add(wMesh);
        continue;
      }
      if (!w.points || w.points.length < 2) continue;
      const ribbon = this.buildRibbonGeometry(w.points, w.kind === 'river' ? 16 : 6, 0.032);
      if (ribbon) {
        const wMesh = new THREE.Mesh(ribbon, this.materials.water);
        wMesh.receiveShadow = true;
        targetGroup.add(wMesh);
      }
    }

    // Real OSM classified roads, kerbs, lane markings, crosswalks, instanced lamps/bollards/benches/trees
    const streets = buildStreetEnvironmentForChunk(roads, buildings, greenAreas, this.materials, {
      castShadows: !this.isSoftwareGl && this.settings.shadowQuality !== 'off',
      spawnLampLights,
      cityName,
      regionId,
    });
    targetGroup.add(streets.group);
    updateStreetPuddles(streets.group, this.currentWetness);
    this.streetVisualBatches.push({
      chunkGroup: targetGroup,
      streetGroup: streets.group,
      lamps: streets.lampPlacements,
      benches: streets.benchPlacements,
      pedestrianObstacles: streets.pedestrianObstacles,
      steam: streets.steamSystem,
      lampsAttached: false,
      benchesAttached: false,
    });
    this.rebuildPedestrianObstacleGrid();
    this.attachPhotorealisticStreetAssets();
    this.detailObjects.push(...streets.detailObjects);
    if (spawnLampLights) {
      for (const [lx, lz] of streets.lampLightPositions) {
        const warmPool = new THREE.PointLight(0xffb866, this.currentLampLightIntensity, 28, 1.5);
        warmPool.position.set(lx, 4.6, lz);
        targetGroup.add(warmPool);
        this.streetLampLights.push(warmPool);
      }
    }

    // Real OSM railways
    for (const rail of railways) {
      if (rail.points.length < 2) continue;
      const geo = this.buildRibbonGeometry(rail.points, 1.5, 0.072);
      if (geo) targetGroup.add(new THREE.Mesh(geo, this.materials.railSteel));
    }

    // Deterministic multi-part PBR architectural buildings preserving exact OSM footprints & IDs
    const built = buildBuildingsForChunk(
      buildings,
      regionId,
      this.materials,
      !this.isSoftwareGl && this.settings.shadowQuality !== 'off',
      cityName
    );
    targetGroup.add(built.group);
    if (built.visualRecords.length > 0) {
      this.buildingVisualBatches.push({
        chunkGroup: targetGroup,
        entries: built.visualRecords.map((record) => ({ record, visual: null })),
      });
      this.attachPhotorealisticBuildingAssets();
    }
    this.detailObjects.push(...built.detailObjects);
    this.entranceMarkers.push(...built.entranceMarkers);
  }

  public loadChunk(chunk: WorldChunkData): void {
    this.irradianceVolume?.dispose();
    this.irradianceVolume = null;
    this.endDialogue();
    this.exitBuildingImmediate();
    this.clearCharacterAnimationRuntimes();
    this.disposeGroupChildren(this.interiorGroup);
    this.activeInteriorHotelVisual = null;
    this.activeInteriorHotelLobbyVisual = null;
    this.activeInteriorRestaurantVisual = null;
    this.activeInteriorUndergroundVisual = null;
    this.activeInteriorSafehouseVisual = null;
    this.activeChunk = chunk;
    this.worldOrigin = { lat: chunk.origin.lat, lon: chunk.origin.lon };
    this.londonEnvironment?.dispose();
    this.londonEnvironment = null;
    this.londonCollisionWaterAreas = [];
    this.disposeGroupChildren(this.exteriorGroup);
    this.streetVisualBatches = [];
    this.pedestrianObstacleGrid.clear();
    this.buildingVisualBatches = [];
    this.buildingLodAccum = 0;
    this.clearAllVehicleRigs();
    this.vehicleRegistry.clear();
    this.exteriorNpcs = [];
    this.entranceMarkers = [];
    this.streetLampLights = [];
    this.detailObjects = [];
    this.loadedChunkIds.clear();
    this.loadedChunkGroups.clear();
    this.streamedBuildingsByChunk.clear();
    this.streamedRoadsByChunk.clear();
    this.streamedWaterAreasByChunk.clear();
    this.streamedSurfaceRoads = [];
    this.streamedSurfaceWaterAreas = [];
    this.vehicleWorldIndex.rebuild([], []);
    this.roadSurfaceRefreshAccum = 0;
    this.parkedTrafficRefreshAccum = 0;
    this.ownedOsmIdsByChunk.clear();
    this.renderedBuildingOsmIds.clear();
    this.renderedRoadOsmIds.clear();
    this.renderedRailOsmIds.clear();
    this.renderedGreenOsmIds.clear();
    this.renderedWaterOsmIds.clear();
    this.roadGraph.clear();
    this.streamManager.reset();
    this.chunkStates.set(chunk.chunkId, 'loading');

    // Ground plane using wet-reactive flagstone pavement PBR material with real-world UV tiling
    const groundGeo = new THREE.PlaneGeometry(1400, 1400);
    const gUv = groundGeo.attributes.uv;
    if (gUv) {
      for (let i = 0; i < gUv.count; i++) {
        gUv.setXY(i, gUv.getX(i) * 180, gUv.getY(i) * 180);
      }
      gUv.needsUpdate = true;
    }
    const ground = new THREE.Mesh(groundGeo, this.materials.pavement);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.exteriorGroup.add(ground);

    // Distant horizon silhouette ring (subtle Thames/Highland ridge backdrop)
    const hillMat = new THREE.MeshStandardMaterial({
      color: chunk.regionId === 'scotland' ? 0x242c26 : 0x1d232a,
      roughness: 0.98,
    });
    const ridgeGeo = new THREE.CylinderGeometry(670, 720, chunk.regionId === 'scotland' ? 54 : 24, 36, 1, true);
    const ridge = new THREE.Mesh(ridgeGeo, hillMat);
    ridge.material.side = THREE.BackSide;
    ridge.position.y = chunk.regionId === 'scotland' ? 22 : 8;
    this.exteriorGroup.add(ridge);

    // Named London landmarks and transport dressing use WGS84 anchors projected
    // into the active floating origin. The layer is scoped to London chunks.
    this.londonEnvironment = buildLondonEnvironment({
      cityName: chunk.city,
      chunkId: chunk.chunkId,
      regionId: chunk.regionId,
      originLat: this.worldOrigin.lat,
      originLon: this.worldOrigin.lon,
      roads: chunk.roads,
    });
    this.londonCollisionWaterAreas = this.londonEnvironment?.getCollisionWaterAreas() ?? [];
    if (this.londonEnvironment) {
      this.exteriorGroup.add(this.londonEnvironment.group);
      if (this.highDetailLondonBusTemplate) {
        this.londonEnvironment.replaceBusModel(this.highDetailLondonBusTemplate);
      }
      this.attachPhotorealisticLondonLandmark();
      this.attachPhotorealisticThamesBoats();
      this.attachPhotorealisticBuckinghamPalace();
      this.attachPhotorealisticWestminsterPalace();
      this.attachPhotorealisticWestminsterAbbey();
      this.attachPhotorealisticVauxhallHeadquarters();
      this.attachPhotorealisticLondonEye();
      this.attachPhotorealisticTowerBridge();
    }

    // Populate primary chunk geometry via deduplicated streaming pipeline
    const bDedup = deduplicateByOsmId(chunk.buildings);
    const rDedup = deduplicateByOsmId(chunk.roads);
    const rlDedup = deduplicateByOsmId(chunk.railways);
    const gDedup = deduplicateByOsmId(chunk.greenAreas);
    const wDedup = deduplicateByOsmId(chunk.waterAreas);

    bDedup.unique.forEach((b) => this.renderedBuildingOsmIds.add(b.osmId));
    rDedup.unique.forEach((r) => this.renderedRoadOsmIds.add(r.osmId));
    rlDedup.unique.forEach((rl) => this.renderedRailOsmIds.add(rl.osmId));
    gDedup.unique.forEach((g) => this.renderedGreenOsmIds.add(g.osmId));
    wDedup.unique.forEach((w) => this.renderedWaterOsmIds.add(w.osmId));

    const primaryGroup = new THREE.Group();
    primaryGroup.name = `stream-chunk-${chunk.chunkId}`;
    this.populateChunkGeometry(
      primaryGroup,
      chunk.regionId,
      bDedup.unique,
      rDedup.unique,
      rlDedup.unique,
      gDedup.unique,
      wDedup.unique,
      true,
      chunk.city,
      chunk.terrain
    );
    this.exteriorGroup.add(primaryGroup);
    this.loadedChunkGroups.set(chunk.chunkId, primaryGroup);
    this.loadedChunkIds.add(chunk.chunkId);
    this.chunkStates.set(chunk.chunkId, 'loaded');
    this.streamManager.markLoaded(chunk.chunkId, true);
    this.streamedBuildingsByChunk.set(chunk.chunkId, bDedup.unique);
    this.streamedRoadsByChunk.set(chunk.chunkId, rDedup.unique);
    this.streamedWaterAreasByChunk.set(chunk.chunkId, wDedup.unique);
    this.rebuildVehicleSurfaceMap();
    this.roadGraph.addRoads(rDedup.unique, chunk.chunkId);
    this.npcDestinationRegistry.clear();
    this.npcDestinationRegistry.registerChunk(chunk);
    this.npcDestinationRegistry.updateAvailability(this.settings.gameTimeMinutes, this.settings.weather);
    this.rebuildStreamedBuildingPool();

    // Automatically attach overlapping adjacent chunks (e.g., Trafalgar Square next to Whitehall)
    const adj = findAdjacentChunks(chunk, this.streamingCandidates);
    for (const c of adj) {
      this.loadAdjacentChunk(c);
    }
    this.streamAdjacentChunksFromProvider(chunk).catch(() => {
      // Non-fatal fallback
    });

    // Spawn player on verified open street facing landmark
    const spawn = resolveOpenSpawnPoint(chunk);
    this.player.x = spawn.x;
    this.player.z = spawn.z;
    this.player.y = 0;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.grounded = true;
    this.player.yaw = spawn.yaw;
    this.player.pitch = 0.12;
    this.playerRig.root.position.set(spawn.x, 0, spawn.z);
    this.playerRig.root.rotation.y = spawn.yaw;

    // Place primary player sedan nearby on clear open street edge (off buildings)
    const carCandX = spawn.x - Math.cos(spawn.yaw) * 3.0 - Math.sin(spawn.yaw) * 4.5;
    const carCandZ = spawn.z + Math.sin(spawn.yaw) * 3.0 - Math.cos(spawn.yaw) * 4.5;
    const candidateBlocked =
      Boolean(checkVehicleBuildingCollision(carCandX, carCandZ, spawn.yaw, 0.98, 2.32, this.buildingGrid)) ||
      this.vehicleWorldIndex.isVehicleFootprintInWater(carCandX, carCandZ, spawn.yaw, 0.98, 2.32);
    const fallbackCarX = spawn.x + 3.2;
    const fallbackCarZ = spawn.z - 4.2;
    const fallbackBlocked =
      Boolean(checkVehicleBuildingCollision(fallbackCarX, fallbackCarZ, spawn.yaw, 0.98, 2.32, this.buildingGrid)) ||
      this.vehicleWorldIndex.isVehicleFootprintInWater(fallbackCarX, fallbackCarZ, spawn.yaw, 0.98, 2.32);
    const carX = !candidateBlocked ? carCandX : !fallbackBlocked ? fallbackCarX : spawn.x;
    const carZ = !candidateBlocked ? carCandZ : !fallbackBlocked ? fallbackCarZ : spawn.z;
    const headlightsNeeded =
      this.settings.gameTimeMinutes >= 1020 ||
      this.settings.gameTimeMinutes < 390 ||
      this.settings.weather === 'rain' ||
      this.settings.weather === 'fog';
    const playerSedan = this.vehicleRegistry.ensurePlayerSedan(
      chunk.chunkId,
      carX,
      carZ,
      spawn.yaw,
      headlightsNeeded
    );
    this.ensureVehicleRig(playerSedan);

    // Fill the nearby roads from the active + adjacent loaded OSM chunks.
    // The same reconciler runs while the player explores so parking moves with the gameplay bubble.
    this.refreshParkedTraffic();

    // Denser AI traffic follows connected OSM drivable roads; avoid exact overlaps with parked vehicles.
    const liveTrafficChunk: WorldChunkData = {
      ...chunk,
      roads: this.streamedSurfaceRoads,
      waterAreas: this.streamedSurfaceWaterAreas,
    };
    const trafficCars = this.trafficController.createTrafficVehiclesForChunk(
      liveTrafficChunk,
      this.roadGraph,
      this.buildingGrid,
      spawn.x,
      spawn.z,
      this.settings.gameTimeMinutes,
      this.settings.weather,
      this.vehicleRegistry.getAllVehicles()
    );
    for (const tv of trafficCars) {
      this.vehicleRegistry.registerVehicle(tv);
      // Avoid constructing full-detail rigs for traffic that begins outside the near bubble.
    }

    // Spawn living NPCs along real OSM streets & story profiles
    this.spawnExteriorNpcs(chunk, spawn);

    // Spatially varying indirect diffuse illumination for the current streamed district.
    // The 45,000 cells are analytic sky/sun + OSM-building occlusion probes, not
    // a stochastic path-traced city bake.
    this.irradianceVolume = createCityIrradianceVolume(this.scene, chunk);

    // Snap camera immediately behind spawn
    this.camPos.set(spawn.x + Math.sin(spawn.yaw) * 3.9, 2.05, spawn.z + Math.cos(spawn.yaw) * 3.9);
    this.camLook.set(spawn.x - Math.sin(spawn.yaw) * 0.85, 1.32, spawn.z - Math.cos(spawn.yaw) * 0.85);

    this.callbacks.onChunkChanged(chunk);
    this.emitHudSnapshot();
  }

  private spawnExteriorNpcs(chunk: WorldChunkData, spawn: { x: number; z: number; yaw: number }): void {
    // Clean up prior chunk NPC simulation entries cleanly (keeps persistent memories inside npcMemoryStore!)
    for (const existing of this.exteriorNpcs) {
      this.npcSim.removeEntity(existing.id);
    }
    this.exteriorNpcs = [];

    const chunkProfiles = this.npcProfiles.filter((p) => p.chunkId === chunk.chunkId);
    const roadNodes = this.roadGraph.getAllNodes();
    const spawnVehicleObstacles: PedestrianObstacle[] = this.vehicleRegistry.getAllVehicles()
      .filter((vehicle) => vehicle.lifecycle === 'ACTIVE')
      .map((vehicle) => ({
        id: vehicle.id,
        x: vehicle.x,
        z: vehicle.z,
        radius: Math.hypot(vehicle.physics.halfWidthMeters, vehicle.physics.halfLengthMeters) + 0.2,
      }));
    const isNpcSpawnBlocked = (x: number, z: number, radius: number): boolean =>
      Boolean(
        findCollidingBuildingIndexed(x, z, radius, this.buildingGrid) ||
        findCollidingPedestrianObstacleIndexed(x, z, radius, this.pedestrianObstacleGrid, spawnVehicleObstacles)
      );
    const roadPool = chunk.roads.filter(
      (r) => r.points.length >= 2 && Math.abs(r.points[0][0]) < 160 && Math.abs(r.points[0][1]) < 160
    );

    // Named important NPCs with stable identity, daily schedules, memories, and branching dialogue
    chunkProfiles.forEach((profile, idx) => {
      const dist = 10 + idx * 8.5;
      const side = idx % 2 === 0 ? 3.2 : -3.2;
      const cx = spawn.x - Math.sin(spawn.yaw) * dist + Math.cos(spawn.yaw) * side;
      const cz = spawn.z - Math.cos(spawn.yaw) * dist - Math.sin(spawn.yaw) * side;
      const blocked = isNpcSpawnBlocked(cx, cz, 0.58);
      const fallbackNode = blocked
        ? roadNodes.find((node) => !isNpcSpawnBlocked(node.x, node.z, 0.58))
        : undefined;
      const safeX = blocked ? (fallbackNode?.x ?? spawn.x + side) : cx;
      const safeZ = blocked ? (fallbackNode?.z ?? spawn.z - 6 - idx * 4) : cz;

      const coatColor = idx === 0 ? 0x6e2f2b : idx === 1 ? 0x2c3645 : 0x3b4238;
      const hairColor = idx % 2 === 0 ? 0x38281c : 0x1c1816;
      const rig = createHumanRig({
        coatColor,
        trouserColor: 0x181a1e,
        accentColor: 0xc6a667,
        hairColor,
        contactShadowTex: this.materials.contactShadow,
      });
      this.apply100StyleMocapToRig(rig);
      rig.root.position.set(safeX, 0, safeZ);
      this.exteriorGroup.add(rig.root);

      const entity: NpcEntityState = {
        id: profile.id,
        profileId: profile.id,
        name: profile.name,
        role: profile.role,
        category: profile.category,
        isImportant: true,
        chunkId: chunk.chunkId,
        appearance: { coatColor, trouserColor: 0x181a1e, skinColor: 0xd8b499, hairColor, accentColor: 0xc6a667 },
        x: safeX,
        z: safeZ,
        yaw: spawn.yaw + Math.PI,
        targetYaw: spawn.yaw + Math.PI,
        baseSpeed: 1.5 + (idx % 2) * 0.15,
        speed: 0,
        lifecycle: 'NOT_INITIALIZED',
        behaviour: 'daily_routine',
        previousBehaviour: null,
        animation: 'idle',
        animationBlend: 0,
        walkPhase: idx * 1.1,
        lod: 'NEAR',
        interactable: true,
        activityLabel: 'District Rounds',
        destinationId: null,
        previousDestinationId: null,
        path: [],
        pathIdx: 0,
        pathFailedCount: 0,
        decisionCooldown: idx === 0 ? 4.0 : 1.5 + idx * 0.9,
        stateTimer: 0,
        waitTimer: idx === 0 ? 3.0 : 0,
        conversationPartnerId: null,
        conversationCooldown: 6,
        greetingTimer: 0,
        animAccum: 0,
        decisionAccum: 0,
        environment: {
          chunkId: chunk.chunkId,
          regionId: chunk.regionId,
          gameTimeMinutes: this.settings.gameTimeMinutes,
          weather: this.settings.weather,
          sheltered: false,
          insideBuildingId: null,
        },
        flags: {},
        error: null,
      };
      this.npcMemoryStore.ensureNpc(profile.id, profile.trustScore, profile.encounters);
      this.npcSim.registerEntity(entity, undefined, idx);

      this.exteriorNpcs.push({
        id: profile.id,
        profileId: profile.id,
        name: profile.name,
        role: profile.role,
        greeting: profile.greeting,
        rig,
        x: safeX,
        z: safeZ,
        yaw: spawn.yaw + Math.PI,
        speed: 0,
        waypoints: [[safeX, safeZ]],
        waypointIdx: 0,
        pose: 'stand',
        lod: 'NEAR',
        walkPhase: idx * 1.1,
      });
    });

    // Diverse ambient civilian population distributed along real OSM road graph nodes & segments
    const coatPalette = [0x2a2f38, 0x3f372e, 0x26322f, 0x4b4640, 0x332c35, 0x1f262e, 0x4a3d33, 0x2d3540];
    const hairPalette = [0x1c1816, 0x38281c, 0x4e3c28, 0x26211e, 0x5c5346];
    const maxCivilians = Math.min(this.npcDensity.maxAmbientNpcsPerChunk, Math.max(roadPool.length, 4));

    for (let i = 0; i < maxCivilians; i++) {
      let sx = spawn.x + Math.cos(i * 1.4) * 20;
      let sz = spawn.z + Math.sin(i * 1.4) * 20;
      if (roadPool.length > 0) {
        const road = roadPool[(i * 5) % roadPool.length];
        sx = road.points[0][0];
        sz = road.points[0][1];
      } else if (roadNodes.length > 0) {
        const node = roadNodes[(i * 7) % roadNodes.length];
        sx = node.x;
        sz = node.z;
      }

      // Guarantee spawn is strictly outside building footprints
      if (isNpcSpawnBlocked(sx, sz, 0.58)) {
        const alt = roadNodes.find((n) => !isNpcSpawnBlocked(n.x, n.z, 0.58));
        if (alt) {
          sx = alt.x;
          sz = alt.z;
        }
      }

      const roleSpec = this.npcSim.pickRoleForSpawn(chunk, i);
      const coatColor = coatPalette[i % coatPalette.length];
      const hairColor = hairPalette[i % hairPalette.length];
      const trouserPalette = [0x17181b, 0x2a2928, 0x343238, 0x202a31, 0x3c3832];
      const skinPalette = [0xd8b499, 0xc99d7c, 0xe0bda0, 0xb78363, 0xe6c9ad, 0x9f7057];
      const accentPalette = [0xc6a667, 0x8796a5, 0x9c6d63, 0x657c6d, 0xa9a194];
      const trouserColor = trouserPalette[(i * 3 + chunk.city.length) % trouserPalette.length];
      const skinColor = skinPalette[(i * 5 + chunk.chunkId.length) % skinPalette.length];
      const accentColor = accentPalette[(i * 7 + chunk.city.length) % accentPalette.length];
      const rig = createHumanRig({
        coatColor,
        trouserColor,
        skinColor,
        hairColor,
        accentColor,
        contactShadowTex: this.materials.contactShadow,
      });
      this.apply100StyleMocapToRig(rig);
      rig.root.position.set(sx, 0, sz);
      this.exteriorGroup.add(rig.root);

      const civId = `civ-${chunk.chunkId}-${i}`;
      const entity: NpcEntityState = {
        id: civId,
        name: getCityNpcName(chunk.city, chunk.regionId, i),
        role: roleSpec.role,
        category: roleSpec.category,
        isImportant: false,
        chunkId: chunk.chunkId,
        appearance: { coatColor, trouserColor, skinColor, hairColor, accentColor },
        x: sx,
        z: sz,
        yaw: 0,
        targetYaw: 0,
        baseSpeed: 1.32 + (i % 5) * 0.16,
        speed: 0,
        lifecycle: 'NOT_INITIALIZED',
        behaviour: 'daily_routine',
        previousBehaviour: null,
        animation: 'idle',
        animationBlend: 0,
        walkPhase: i * 0.7,
        lod: 'MID',
        interactable: true,
        activityLabel: 'Walking in district',
        destinationId: null,
        previousDestinationId: null,
        path: [],
        pathIdx: 0,
        pathFailedCount: 0,
        decisionCooldown: 0.4 + (i % 6) * 0.45,
        stateTimer: 0,
        waitTimer: 0,
        conversationPartnerId: null,
        conversationCooldown: 3 + (i % 5) * 2,
        greetingTimer: 0,
        animAccum: 0,
        decisionAccum: 0,
        environment: {
          chunkId: chunk.chunkId,
          regionId: chunk.regionId,
          gameTimeMinutes: this.settings.gameTimeMinutes,
          weather: this.settings.weather,
          sheltered: false,
          insideBuildingId: null,
        },
        flags: {},
        error: null,
      };
      this.npcSim.registerEntity(entity, undefined, i);

      this.exteriorNpcs.push({
        id: civId,
        name: entity.name,
        role: entity.role,
        greeting: getRegionNpcGreeting(chunk.regionId, roleSpec.role, chunk.city),
        rig,
        x: sx,
        z: sz,
        yaw: 0,
        speed: entity.baseSpeed,
        waypoints: [[sx, sz]],
        waypointIdx: 0,
        pose: 'walk',
        lod: 'MID',
        walkPhase: i * 0.7,
      });
    }
    this.attachPhotorealisticNpcVisuals();
    this.syncAmbientPopulationVisibility();
  }

  private syncAmbientPopulationVisibility(): void {
    const desired = this.npcSim.getDesiredAmbientCount(
      this.activeChunk,
      this.settings.gameTimeMinutes,
      this.settings.weather,
      this.npcDensity.maxAmbientNpcsPerChunk
    );
    const hour = ((this.settings.gameTimeMinutes % 1440) + 1440) % 1440;
    const isNight = hour < 360 || hour >= 1320;
    let ambientShown = 0;

    for (const npc of this.exteriorNpcs) {
      if (npc.profileId) {
        npc.populationVisible = true;
        npc.rig.root.visible = !npc.visualRoot || npc.lod !== 'FAR';
        if (npc.visualRoot) npc.visualRoot.visible = npc.lod === 'FAR';
        continue;
      }
      const entity = this.npcSim.getEntity(npc.id);
      const isNightWorker = entity?.category === 'service';
      const allow = isNightWorker || (!isNight && ambientShown < desired) || (isNight && ambientShown < Math.max(2, desired));
      npc.populationVisible = allow;
      const useFarVisual = Boolean(npc.visualRoot && npc.lod === 'FAR');
      npc.rig.root.visible = allow && !useFarVisual;
      if (npc.visualRoot) npc.visualRoot.visible = allow && useFarVisual;
      if (allow) ambientShown++;
    }
  }

  private buildRibbonGeometry(points: Array<[number, number]>, width: number, y: number): THREE.BufferGeometry | null {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const half = width * 0.5;
    let dist = 0;

    for (let i = 0; i < points.length; i++) {
      const [px, pz] = points[i];
      let dx = 0;
      let dz = 0;
      if (i < points.length - 1) {
        dx += points[i + 1][0] - px;
        dz += points[i + 1][1] - pz;
      }
      if (i > 0) {
        dx += px - points[i - 1][0];
        dz += pz - points[i - 1][1];
        dist += Math.hypot(px - points[i - 1][0], pz - points[i - 1][1]);
      }
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;

      positions.push(px + nx * half, y, pz + nz * half);
      positions.push(px - nx * half, y, pz - nz * half);
      uvs.push(0, dist * 0.08);
      uvs.push(1, dist * 0.08);

      if (i > 0) {
        const base = (i - 1) * 2;
        indices.push(base, base + 2, base + 1);
        indices.push(base + 1, base + 2, base + 3);
      }
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private createInteriorPropVisual(prop: InteriorProp, accentColor: number): THREE.Group {
    const root = new THREE.Group();
    root.name = `interior-prop-${prop.id}`;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.rotY ?? 0;
    if (prop.kind === 'elevator') {
      root.userData.interiorElevator = true;
      root.userData.elevatorDoorSlideMeters = Math.min(0.9, Math.max(0.55, prop.w * 0.46));
    }

    const isUpholstered = prop.kind === 'sofa' || prop.kind === 'chair' || prop.kind === 'bed';
    const isTimber = ['table', 'desk', 'counter', 'reception', 'shelf'].includes(prop.kind);
    const isMetalwork = prop.kind === 'elevator';
    const mainSource = isUpholstered
      ? this.materials.fabric
      : isTimber
        ? this.materials.wood
        : isMetalwork
          ? this.materials.ironMetal
          : prop.kind === 'pillar'
            ? this.materials.portlandStone
            : this.materials.bathStone;
    const mainMat = mainSource.clone();
    mainMat.color.setHex(prop.color);
    mainMat.roughness = isUpholstered ? 0.92 : isTimber ? 0.72 : isMetalwork ? 0.3 : 0.86;
    mainMat.metalness = prop.kind === 'pillar' ? 0.035 : isMetalwork ? 0.68 : 0.025;
    if (mainMat instanceof THREE.MeshPhysicalMaterial) {
      mainMat.sheen = isUpholstered ? 0.26 : 0.035;
      mainMat.sheenRoughness = 0.96;
      mainMat.clearcoat = prop.kind === 'counter' || prop.kind === 'reception' ? 0.2 : 0.025;
    }

    const trimMat = this.materials.brassAccent.clone();
    trimMat.color.setHex(accentColor);
    trimMat.roughness = 0.32;
    const darkMat = this.materials.ironMetal.clone();
    darkMat.color.setHex(0x17191d);
    darkMat.roughness = 0.72;
    const softMat = this.materials.fabric.clone();
    softMat.color.setHex(prop.kind === 'bed' ? 0xd5d0c5 : 0x68635b);
    softMat.roughness = 0.94;

    const addBox = (
      name: string,
      width: number,
      height: number,
      depth: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.name = name;
      mesh.position.set(x, y, z);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };
    const addLegs = (width: number, depth: number, height: number, thickness: number, material: THREE.Material) => {
      for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
          addBox('furniture-leg', thickness, height, thickness,
            x * (width * 0.5 - thickness), height * 0.5,
            z * (depth * 0.5 - thickness), material);
        }
      }
    };

    switch (prop.kind) {
      case 'elevator': {
        // Double sliding lift doors inside a framed metal portal, with a
        // call-button panel and a small floor indicator above the header.
        const w = Math.max(1.35, prop.w);
        const h = Math.max(2.4, prop.h);
        const d = Math.max(0.34, prop.d);
        const frameWidth = 0.11;
        const doorWidth = (w - frameWidth * 2.7) * 0.5;
        const darkDoor = new THREE.MeshPhysicalMaterial({
          color: 0x252a2e,
          metalness: 0.72,
          roughness: 0.26,
          clearcoat: 0.7,
          clearcoatRoughness: 0.18,
        });
        const satinDoor = new THREE.MeshPhysicalMaterial({
          color: prop.color,
          metalness: 0.78,
          roughness: 0.24,
          clearcoat: 0.8,
          clearcoatRoughness: 0.14,
        });
        const indicatorMat = new THREE.MeshStandardMaterial({
          color: 0x18374c,
          emissive: 0x2b91be,
          emissiveIntensity: 0.8,
          roughness: 0.22,
          metalness: 0.24,
        });
        addBox('elevator-portal-left', frameWidth, h, d, -w * 0.5 + frameWidth * 0.5, h * 0.5, 0, trimMat);
        addBox('elevator-portal-right', frameWidth, h, d, w * 0.5 - frameWidth * 0.5, h * 0.5, 0, trimMat);
        addBox('elevator-portal-header', w, 0.16, d, 0, h - 0.08, 0, trimMat);
        addBox('elevator-door-left', doorWidth, h * 0.87, 0.075, -doorWidth * 0.5 - 0.025, h * 0.46, 0.045, satinDoor);
        addBox('elevator-door-right', doorWidth, h * 0.87, 0.075, doorWidth * 0.5 + 0.025, h * 0.46, 0.045, darkDoor);
        addBox('elevator-door-seam', 0.018, h * 0.82, 0.02, 0, h * 0.46, 0.09, trimMat);
        addBox('elevator-floor-indicator', 0.34, 0.23, 0.045, 0, h + 0.22, 0.055, darkMat);
        addBox('elevator-indicator-screen', 0.25, 0.13, 0.016, 0, h + 0.22, 0.083, indicatorMat);
        addBox('elevator-call-panel', 0.19, 0.55, 0.075, w * 0.5 + 0.16, 1.22, 0.03, darkMat);
        const callButton = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.035, 12), trimMat);
        callButton.rotation.x = Math.PI / 2;
        callButton.position.set(w * 0.5 + 0.16, 1.32, 0.09);
        root.add(callButton);
        addBox('elevator-threshold', w * 0.94, 0.055, d + 0.18, 0, 0.035, 0, trimMat);
        break;
      }
      case 'chair': {
        const seatY = Math.min(0.52, prop.h);
        addLegs(prop.w, prop.d, Math.max(0.34, seatY - 0.07), 0.065, darkMat);
        addBox('chair-seat', prop.w, 0.12, prop.d, 0, seatY, 0, mainMat);
        addBox('chair-back', prop.w * 0.9, Math.max(0.42, prop.h - seatY), 0.095,
          0, seatY + Math.max(0.42, prop.h - seatY) * 0.5, prop.d * 0.42, mainMat);
        for (const x of [-1, 1]) {
          addBox('chair-back-slat', 0.055, Math.max(0.28, prop.h - seatY - 0.08), 0.045,
            x * prop.w * 0.29, seatY + Math.max(0.42, prop.h - seatY) * 0.5, prop.d * 0.32, trimMat);
        }
        break;
      }
      case 'table':
      case 'desk':
      case 'counter':
      case 'reception': {
        const topThickness = prop.kind === 'table' ? 0.12 : 0.14;
        const topY = Math.max(0.48, prop.h - topThickness * 0.5);
        addLegs(prop.w, prop.d, Math.max(0.34, prop.h - topThickness), prop.kind === 'table' ? 0.075 : 0.1, darkMat);
        addBox('furniture-top', prop.w, topThickness, prop.d, 0, topY, 0, mainMat);
        addBox('furniture-edge-inlay', prop.w * 0.98, 0.025, prop.d * 0.98, 0, topY + topThickness * 0.42, 0, trimMat);
        if (prop.kind === 'desk' || prop.kind === 'reception') {
          addBox('drawer-unit', Math.min(0.72, prop.w * 0.3), 0.34, prop.d * 0.72,
            -prop.w * 0.28, topY - 0.23, 0, mainMat);
          if (prop.kind === 'desk') {
            addBox('monitor-housing', 0.72, 0.46, 0.075, 0, topY + 0.28, -prop.d * 0.22, darkMat);
            addBox('monitor-screen', 0.65, 0.37, 0.012, 0, topY + 0.29, -prop.d * 0.175,
              new THREE.MeshStandardMaterial({ color: 0x243340, emissive: 0x14212a, emissiveIntensity: 0.18, roughness: 0.28 }));
            addBox('keyboard', 0.48, 0.025, 0.16, 0, topY + 0.085, prop.d * 0.2, darkMat);
            const documentMat = new THREE.MeshStandardMaterial({ color: 0xe1ddd3, roughness: 0.94 });
            addBox('paper-stack', 0.32, 0.025, 0.24, -prop.w * 0.29, topY + 0.085, prop.d * 0.16, documentMat);
            addBox('closed-notebook', 0.34, 0.035, 0.25, prop.w * 0.29, topY + 0.095, prop.d * 0.15,
              new THREE.MeshStandardMaterial({ color: 0x35424a, roughness: 0.88 }));
            const pen = new THREE.Mesh(
              new THREE.CylinderGeometry(0.008, 0.008, 0.25, 7),
              new THREE.MeshStandardMaterial({ color: 0xb59a6b, metalness: 0.72, roughness: 0.28 })
            );
            pen.rotation.z = Math.PI * 0.46;
            pen.position.set(-prop.w * 0.29, topY + 0.11, prop.d * 0.16);
            root.add(pen);
          } else {
            addBox('reception-sign-base', 0.48, 0.06, 0.22, prop.w * 0.2, topY + 0.1, -prop.d * 0.12, darkMat);
            addBox('reception-sign-face', 0.44, 0.25, 0.025, prop.w * 0.2, topY + 0.25, -prop.d * 0.12,
              new THREE.MeshStandardMaterial({ color: 0x27323a, roughness: 0.8, emissive: 0x11191e, emissiveIntensity: 0.12 }));
          }
        }
        if (prop.kind === 'table') {
          const ceramicMat = new THREE.MeshPhysicalMaterial({ color: 0xe5e0d6, roughness: 0.24, clearcoat: 0.28 });
          const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.018, 16), ceramicMat);
          saucer.position.set(prop.w * 0.2, topY + topThickness * 0.5 + 0.01, -prop.d * 0.12);
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.068, 0.14, 14), ceramicMat);
          cup.position.set(prop.w * 0.2, topY + topThickness * 0.5 + 0.085, -prop.d * 0.12);
          const handle = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.012, 6, 12), ceramicMat);
          handle.position.set(prop.w * 0.2 + 0.082, topY + topThickness * 0.5 + 0.09, -prop.d * 0.12);
          const menu = addBox(
            'table-menu-card',
            0.22,
            0.012,
            0.3,
            -prop.w * 0.22,
            topY + topThickness * 0.5 + 0.014,
            prop.d * 0.12,
            new THREE.MeshStandardMaterial({ color: 0x51453a, roughness: 0.88 })
          );
          menu.rotation.y = 0.18;
          root.add(saucer, cup, handle);
        }
        if (prop.kind === 'counter') {
          addBox('counter-payment-terminal', 0.2, 0.22, 0.24, prop.w * 0.3, topY + 0.18, -prop.d * 0.1, darkMat);
          addBox('counter-terminal-screen', 0.16, 0.11, 0.012, prop.w * 0.3, topY + 0.23, -prop.d * 0.1 - 0.13,
            new THREE.MeshStandardMaterial({ color: 0x30464c, emissive: 0x1c3035, emissiveIntensity: 0.22, roughness: 0.24 }));
        }
        break;
      }
      case 'shelf': {
        addBox('shelf-back-panel', prop.w, prop.h, 0.09, 0, prop.h * 0.5, prop.d * 0.43, mainMat);
        for (const x of [-1, 1]) {
          addBox('shelf-upright', 0.11, prop.h, prop.d, x * (prop.w * 0.5 - 0.055), prop.h * 0.5, 0, mainMat);
        }
        const levels = Math.max(3, Math.min(6, Math.floor(prop.h / 0.38)));
        for (let level = 0; level < levels; level++) {
          const y = 0.12 + (level / Math.max(1, levels - 1)) * (prop.h - 0.24);
          addBox('shelf-board', prop.w, 0.075, prop.d, 0, y, 0, trimMat);
          for (let book = 0; book < 4; book++) {
            const bookWidth = prop.w * 0.085;
            const palette = [0x6c3935, 0x394b54, 0x8b7653, 0x3f493c];
            const material = new THREE.MeshStandardMaterial({ color: palette[(book + level) % palette.length], roughness: 0.82 });
            addBox('shelf-book', bookWidth, 0.22 + ((book + level) % 3) * 0.045, Math.max(0.12, prop.d * 0.48),
              -prop.w * 0.32 + book * prop.w * 0.19, y + 0.13, -prop.d * 0.05, material);
          }
        }
        break;
      }
      case 'sofa': {
        const armW = Math.min(0.22, prop.w * 0.2);
        addBox('sofa-base', prop.w, prop.h * 0.52, prop.d, 0, prop.h * 0.28, 0, mainMat);
        addBox('sofa-back', prop.w, prop.h * 0.72, 0.28, 0, prop.h * 0.64, prop.d * 0.36, mainMat);
        for (const x of [-1, 1]) {
          addBox('sofa-arm', armW, prop.h * 0.82, prop.d, x * (prop.w * 0.5 - armW * 0.5), prop.h * 0.5, 0, mainMat);
          addBox('sofa-cushion', prop.w * 0.42, prop.h * 0.14, prop.d * 0.64,
            x * prop.w * 0.23, prop.h * 0.58, -prop.d * 0.08, softMat);
        }
        addBox('sofa-seat-cushion', prop.w * 0.72, prop.h * 0.15, prop.d * 0.72, 0, prop.h * 0.57, -prop.d * 0.08, softMat);
        break;
      }
      case 'bed': {
        addBox('bed-frame', prop.w, 0.28, prop.d, 0, 0.28, 0, darkMat);
        addBox('bed-mattress', prop.w * 0.98, 0.26, prop.d * 0.96, 0, 0.53, 0, softMat);
        addBox('bed-duvet', prop.w * 0.96, 0.11, prop.d * 0.68, 0, 0.69, prop.d * 0.12,
          new THREE.MeshStandardMaterial({ color: 0xc8c4bb, roughness: 0.96 }));
        for (const x of [-1, 1]) {
          addBox('bed-pillow', prop.w * 0.39, 0.13, prop.d * 0.2, x * prop.w * 0.24, 0.73, -prop.d * 0.34, softMat);
        }
        addBox('bed-headboard', prop.w * 1.04, Math.max(0.7, prop.h * 0.75), 0.16, 0, prop.h * 0.56, -prop.d * 0.48, mainMat);
        break;
      }
      case 'lamp': {
        const metal = new THREE.MeshStandardMaterial({ color: 0x26282c, metalness: 0.82, roughness: 0.3 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.08, 16), metal);
        base.position.y = 0.04;
        root.add(base);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, Math.max(0.5, prop.h - 0.45), 10), metal);
        stem.position.y = Math.max(0.3, prop.h * 0.48);
        root.add(stem);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.32, 14, 1, true), trimMat);
        shade.position.y = Math.max(0.6, prop.h - 0.16);
        root.add(shade);
        const glow = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xffd99a }));
        glow.position.y = Math.max(0.52, prop.h - 0.34);
        root.add(glow);
        break;
      }
      case 'plant': {
        const potMat = new THREE.MeshStandardMaterial({ color: 0x75665a, roughness: 0.88 });
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(prop.w * 0.28, prop.w * 0.34, prop.h * 0.28, 12), potMat);
        pot.position.y = prop.h * 0.14;
        root.add(pot);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, prop.h * 0.62, 7),
          new THREE.MeshStandardMaterial({ color: 0x463a2c, roughness: 0.95 }));
        trunk.position.y = prop.h * 0.58;
        root.add(trunk);
        const leafMat = new THREE.MeshStandardMaterial({ color: 0x3c5941, roughness: 0.92 });
        for (let i = 0; i < 7; i++) {
          const angle = (i / 7) * Math.PI * 2;
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(prop.w * 0.22, 8, 7), leafMat);
          leaf.position.set(Math.cos(angle) * prop.w * 0.22, prop.h * 0.64 + (i % 3) * 0.12, Math.sin(angle) * prop.d * 0.22);
          leaf.scale.set(0.8, 1.45, 0.8);
          root.add(leaf);
        }
        break;
      }
      case 'plinth': {
        addBox('display-plinth', prop.w, prop.h, prop.d, 0, prop.h * 0.5, 0, mainMat);
        addBox('display-cap', prop.w * 1.08, 0.08, prop.d * 1.08, 0, prop.h + 0.04, 0, trimMat);
        const caseMat = new THREE.MeshPhysicalMaterial({ color: 0x9bb4c5, transparent: true, opacity: 0.14, roughness: 0.08, metalness: 0.02, transmission: 0.34, thickness: 0.12, depthWrite: false });
        const glassCase = new THREE.Mesh(new THREE.BoxGeometry(prop.w * 0.78, 0.48, prop.d * 0.78), caseMat);
        glassCase.position.y = prop.h + 0.32;
        root.add(glassCase);
        break;
      }
      case 'pillar': {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(prop.w * 0.43, prop.w * 0.5, prop.h * 0.86, 16), mainMat);
        shaft.position.y = prop.h * 0.5;
        root.add(shaft);
        addBox('pillar-base', prop.w * 1.24, 0.16, prop.d * 1.24, 0, 0.08, 0, trimMat);
        addBox('pillar-capital', prop.w * 1.3, 0.18, prop.d * 1.3, 0, prop.h * 0.92, 0, trimMat);
        break;
      }
      default: {
        addBox('furniture-body', prop.w, prop.h, prop.d, 0, prop.h * 0.5, 0, mainMat);
        break;
      }
    }

    // Physical, readable clue dressing: each evidence-bearing prop carries a
    // bespoke paper, ledger or annotated volume instead of being an invisible trigger.
    if (prop.investigationClueId) {
      const clueId = prop.investigationClueId;
      const shelfSurface = prop.kind === 'shelf' ? Math.min(1.35, prop.h * 0.68) : prop.h;
      const surfaceY = shelfSurface + 0.055;
      const paperMat = new THREE.MeshStandardMaterial({
        color: clueId === 'clue-northern-annotation' ? 0xd9d0b8 : 0xe8e1d1,
        roughness: 0.94,
      });
      const folderMat = new THREE.MeshPhysicalMaterial({
        color: clueId === 'clue-guest-ledger' ? 0x283a36 : 0x4b3a2c,
        roughness: 0.76,
        sheen: 0.12,
      });
      const inkMat = new THREE.MeshStandardMaterial({ color: 0x343b40, roughness: 0.9 });
      const waxMat = new THREE.MeshPhysicalMaterial({
        color: 0x7a3029,
        roughness: 0.42,
        clearcoat: 0.35,
      });
      const bookLike = clueId === 'clue-guest-ledger' || clueId === 'clue-northern-annotation';
      const itemWidth = Math.min(bookLike ? 0.72 : 0.58, Math.max(0.42, prop.w * 0.32));
      const itemDepth = Math.min(bookLike ? 0.92 : 0.72, Math.max(0.36, prop.d * 0.7));
      const item = new THREE.Group();
      item.name = `physical-investigation-clue-${clueId}`;
      item.position.set(
        clueId === 'clue-double-seal' ? -prop.w * 0.22 : prop.w * 0.12,
        surfaceY,
        clueId === 'clue-courier-slip' ? prop.d * 0.12 : -prop.d * 0.08
      );
      item.rotation.y = clueId === 'clue-northern-annotation' ? -0.18 : 0.08;

      const cover = new THREE.Mesh(
        new THREE.BoxGeometry(itemWidth, 0.045, itemDepth),
        bookLike ? folderMat : paperMat
      );
      cover.position.y = 0.035;
      cover.castShadow = !this.isSoftwareGl;
      item.add(cover);

      if (bookLike) {
        const pages = new THREE.Mesh(
          new THREE.BoxGeometry(itemWidth * 0.94, 0.035, itemDepth * 0.94),
          paperMat
        );
        pages.position.set(0, 0.075, 0);
        item.add(pages);
        const spine = new THREE.Mesh(
          new THREE.BoxGeometry(0.055, 0.09, itemDepth),
          trimMat
        );
        spine.position.set(-itemWidth * 0.48, 0.045, 0);
        item.add(spine);
      } else {
        for (let line = 0; line < 4; line++) {
          const rule = new THREE.Mesh(
            new THREE.BoxGeometry(itemWidth * (line % 2 ? 0.72 : 0.84), 0.006, 0.012),
            inkMat
          );
          rule.position.set(0, 0.061, -itemDepth * 0.3 + line * 0.105);
          item.add(rule);
        }
      }

      const seal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.082, 0.025, 18),
        waxMat
      );
      seal.position.set(itemWidth * 0.25, 0.066, itemDepth * 0.23);
      item.add(seal);

      const clueTab = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.025, 0.19),
        trimMat
      );
      clueTab.position.set(itemWidth * 0.43, 0.078, -itemDepth * 0.28);
      item.add(clueTab);
      root.add(item);

      // Restrained brass locator gives the player a fair visual cue without
      // turning the interior into a field of glowing game markers.
      const locator = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.012, 6, 24),
        new THREE.MeshStandardMaterial({
          color: 0xc6a667,
          emissive: 0x8b672b,
          emissiveIntensity: 0.42,
          metalness: 0.72,
          roughness: 0.3,
        })
      );
      locator.name = `clue-locator-${clueId}`;
      locator.rotation.x = -Math.PI / 2;
      locator.position.set(item.position.x, surfaceY + 0.14, item.position.z);
      root.add(locator);
    }

    return root;
  }

  public enterBuilding(building: OsmBuilding): void {
    const layout = generateInteriorLayout(building, this.activeChunk.chunkId, this.activeChunk.city, this.activeChunk.regionId);
    const returnX = this.player.x;
    const returnZ = this.player.z;

    for (const npc of this.interiorNpcs) disposeHumanRig(npc.rig);
    this.disposeGroupChildren(this.interiorGroup);
    this.interiorNpcs = [];
    this.activeInteriorHotelVisual = null;
    this.activeInteriorHotelLobbyVisual = null;
    this.activeInteriorRestaurantVisual = null;
    this.activeInteriorUndergroundVisual = null;
    this.activeInteriorSafehouseVisual = null;
    this.activeInteriorOfficeVisual = null;
    this.activeInteriorPrivateLoungeVisual = null;

    const hw = layout.width * 0.5;
    const hd = layout.depth * 0.5;
    const h = layout.ceilingHeight;

    const isUndergroundStation = layout.templateId === 'underground';
    const floorSource = isUndergroundStation ? this.materials.rock : this.materials.wood;
    const floorMat = floorSource.clone();
    floorMat.color.setHex(layout.floorColor);
    floorMat.roughness = isUndergroundStation ? 0.9 : 0.68;
    floorMat.metalness = isUndergroundStation ? 0.015 : 0.035;

    const wallMat = this.materials.stuccoPlaster.clone();
    wallMat.color.setHex(layout.wallColor);
    wallMat.roughness = 0.9;
    wallMat.metalness = 0.025;
    wallMat.normalScale.set(0.3, 0.3);

    const ceilMat = this.materials.stuccoPlaster.clone();
    ceilMat.color.setHex(0x1a1b1e);
    ceilMat.roughness = 0.96;
    ceilMat.metalness = 0.01;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(layout.width, layout.depth), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(layout.width, layout.depth), ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = h;
    this.interiorGroup.add(floor, ceil);

    // Architectural finishing: continuous skirting, ceiling coving and a glazed feature window.
    const baseboardHeight = 0.16;
    const baseboardDepth = 0.09;
    const covingHeight = 0.13;
    const covingDepth = 0.12;
    const trimMeshes: THREE.Mesh[] = [
      new THREE.Mesh(new THREE.BoxGeometry(layout.width, baseboardHeight, baseboardDepth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(layout.width, baseboardHeight, baseboardDepth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(baseboardDepth, baseboardHeight, layout.depth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(baseboardDepth, baseboardHeight, layout.depth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(layout.width, covingHeight, covingDepth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(layout.width, covingHeight, covingDepth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(covingDepth, covingHeight, layout.depth), this.materials.corniceTrim),
      new THREE.Mesh(new THREE.BoxGeometry(covingDepth, covingHeight, layout.depth), this.materials.corniceTrim),
    ];
    const trimPositions: Array<[number, number, number]> = [
      [0, baseboardHeight * 0.5, -hd + 0.19],
      [0, baseboardHeight * 0.5, hd - 0.19],
      [-hw + 0.19, baseboardHeight * 0.5, 0],
      [hw - 0.19, baseboardHeight * 0.5, 0],
      [0, h - covingHeight * 0.5, -hd + 0.19],
      [0, h - covingHeight * 0.5, hd - 0.19],
      [-hw + 0.19, h - covingHeight * 0.5, 0],
      [hw - 0.19, h - covingHeight * 0.5, 0],
    ];
    trimMeshes.forEach((mesh, index) => {
      mesh.position.set(...trimPositions[index]);
      mesh.receiveShadow = true;
      this.interiorGroup.add(mesh);
    });

    const showFeatureWindow = shouldRenderInteriorFeatureWindow(layout.templateId);
    const featureWindowWidth = showFeatureWindow ? Math.min(4.2, layout.width * 0.42) : 0;
    const featureWindowHeight = Math.min(1.65, h * 0.46);
    const featureWindowY = Math.max(1.6, h * 0.58);
    const featureWindowZ = -hd + 0.205;

    if (showFeatureWindow) {
      const featureWindow = new THREE.Mesh(
        new THREE.BoxGeometry(featureWindowWidth, featureWindowHeight, 0.045),
        this.materials.modernGlass
      );
      featureWindow.name = 'interior-feature-window';
      featureWindow.position.set(0, featureWindowY, featureWindowZ);
      featureWindow.receiveShadow = true;
      const windowFrameParts = [
        { w: 0.12, h: featureWindowHeight + 0.2, d: 0.1, x: -featureWindowWidth * 0.5, y: featureWindowY, z: featureWindowZ + 0.04 },
        { w: 0.12, h: featureWindowHeight + 0.2, d: 0.1, x: featureWindowWidth * 0.5, y: featureWindowY, z: featureWindowZ + 0.04 },
        { w: featureWindowWidth + 0.24, h: 0.12, d: 0.1, x: 0, y: featureWindowY - featureWindowHeight * 0.5 - 0.04, z: featureWindowZ + 0.04 },
        { w: featureWindowWidth + 0.24, h: 0.12, d: 0.1, x: 0, y: featureWindowY + featureWindowHeight * 0.5 + 0.04, z: featureWindowZ + 0.04 },
        { w: 0.065, h: featureWindowHeight, d: 0.08, x: 0, y: featureWindowY, z: featureWindowZ + 0.075 },
        { w: featureWindowWidth, h: 0.055, d: 0.08, x: 0, y: featureWindowY, z: featureWindowZ + 0.075 },
      ];
      const featureWindowFrames = windowFrameParts.map((part) => {
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(part.w, part.h, part.d),
          this.materials.corniceTrim
        );
        frame.position.set(part.x, part.y, part.z);
        frame.castShadow = true;
        return frame;
      });
      this.interiorGroup.add(featureWindow, ...featureWindowFrames);
    } else {
      // An underground concourse has a full tiled wall and an illuminated
      // route diagram instead of an impossible window to the outside world.
      const routeBoard = new THREE.Group();
      routeBoard.name = 'underground-route-board';
      routeBoard.position.set(0, h * 0.64, -hd + 0.19);

      const boardFrame = new THREE.Mesh(
        new THREE.BoxGeometry(5.5, 2.55, 0.2),
        this.materials.ironMetal
      );
      boardFrame.name = 'underground-route-board-frame';
      routeBoard.add(boardFrame);

      const boardFace = new THREE.Mesh(
        new THREE.PlaneGeometry(5.2, 2.25),
        new THREE.MeshBasicMaterial({ color: 0x111b24 })
      );
      boardFace.name = 'underground-route-board-face';
      boardFace.position.z = 0.112;
      routeBoard.add(boardFace);

      const routeLines: Array<{ color: number; points: Array<[number, number]> }> = [
        { color: 0xd94a42, points: [[-2.1, -0.55], [-1.4, 0.18], [-0.65, -0.18], [0.15, 0.62], [1.1, 0.15], [2.05, 0.62]] },
        { color: 0x3e86b8, points: [[-2.1, 0.58], [-1.15, 0.58], [-0.35, -0.45], [0.8, -0.45], [2.05, 0.2]] },
        { color: 0x69a875, points: [[-2.0, -0.02], [-0.95, -0.02], [-0.1, 0.42], [0.85, 0.42], [1.95, -0.42]] },
      ];
      for (const [index, route] of routeLines.entries()) {
        const points = route.points.map(([x, y]) => new THREE.Vector3(x, y, 0.135 + index * 0.002));
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const material = new THREE.LineBasicMaterial({ color: route.color });
        const line = new THREE.Line(geometry, material);
        line.name = `underground-route-line-${index + 1}`;
        routeBoard.add(line);

        for (const [stationIndex, point] of points.entries()) {
          const station = new THREE.Mesh(
            new THREE.CircleGeometry(0.075, 12),
            new THREE.MeshBasicMaterial({ color: 0xe8e4da })
          );
          station.name = `underground-route-station-${index + 1}-${stationIndex + 1}`;
          station.position.copy(point);
          station.position.z += 0.004;
          routeBoard.add(station);
        }
      }
      this.interiorGroup.add(routeBoard);

      const departuresHeader = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 0.54, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x172d37, emissive: 0x102b36, emissiveIntensity: 0.45, roughness: 0.52 })
      );
      departuresHeader.name = 'underground-departures-header';
      departuresHeader.position.set(0, h - 0.86, -hd + 0.22);
      this.interiorGroup.add(departuresHeader);
    }

    // Tailored curtains use a folded subdivided cloth surface rather than flat placeholder panels.
    if (
      layout.templateId === 'cafe' ||
      layout.templateId === 'restaurant' ||
      layout.templateId === 'hotel' ||
      layout.templateId === 'residential' ||
      layout.templateId === 'casino-lounge'
    ) {
      const curtainWidth = Math.min(0.82, featureWindowWidth * 0.22);
      const curtainHeight = featureWindowHeight + 0.16;
      const curtainMaterial = new THREE.MeshPhysicalMaterial({
        color: layout.templateId === 'hotel' ? 0x4a3d38 : 0x514b43,
        roughness: 0.96,
        sheen: 0.08,
        sheenRoughness: 0.98,
        side: THREE.DoubleSide,
      });
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, featureWindowWidth + 0.42, 12),
        this.materials.ironMetal
      );
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, featureWindowY + featureWindowHeight * 0.5 + 0.16, featureWindowZ + 0.16);
      this.interiorGroup.add(rod);

      for (const side of [-1, 1]) {
        const curtainGeometry = new THREE.PlaneGeometry(curtainWidth, curtainHeight, 18, 12);
        const positions = curtainGeometry.attributes.position;
        for (let vertex = 0; vertex < positions.count; vertex++) {
          const u = positions.getX(vertex) / curtainWidth + 0.5;
          const fold = Math.cos(u * Math.PI * 8) * 0.032;
          const hem = Math.pow(Math.abs(positions.getY(vertex) / (curtainHeight * 0.5)), 3) * 0.008;
          positions.setZ(vertex, fold + hem);
        }
        positions.needsUpdate = true;
        curtainGeometry.computeVertexNormals();
        const curtain = new THREE.Mesh(curtainGeometry, curtainMaterial);
        curtain.position.set(
          side * (featureWindowWidth * 0.5 - curtainWidth * 0.5 + 0.035),
          featureWindowY,
          featureWindowZ + 0.18
        );
        curtain.castShadow = true;
        curtain.receiveShadow = true;
        const tieback = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 6, 14), this.materials.brassAccent);
        tieback.position.set(curtain.position.x, featureWindowY - 0.24, featureWindowZ + 0.25);
        this.interiorGroup.add(curtain, tieback);
      }
    }

    // Framed wall art adds a small, category-neutral layer of visual identity.
    const galleryFrameMaterial = this.materials.corniceTrim;
    const galleryCanvasMaterials = [0x34434a, 0x594538].map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.92 })
    );
    const galleryArtwork = [
      { x: -hw + 0.205, z: -0.65, rotationY: Math.PI / 2, canvas: galleryCanvasMaterials[0] },
      { x: hw - 0.205, z: 0.65, rotationY: -Math.PI / 2, canvas: galleryCanvasMaterials[1] },
    ];
    galleryArtwork.forEach((art, index) => {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.94, 0.09), galleryFrameMaterial);
      frame.position.set(art.x, Math.min(2.35, h * 0.62), art.z);
      frame.rotation.y = art.rotationY;
      const canvas = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.72), art.canvas);
      canvas.position.set(art.x + Math.sin(art.rotationY) * 0.052, frame.position.y, art.z);
      canvas.rotation.y = art.rotationY;
      const brushstroke = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 12, 10),
        new THREE.MeshStandardMaterial({
          color: index === 0 ? 0xc0a16c : 0x8c6d57,
          roughness: 0.94,
        })
      );
      brushstroke.scale.set(1.45, 0.48, 0.12);
      brushstroke.position.set(
        canvas.position.x + Math.sin(art.rotationY) * 0.014,
        canvas.position.y + 0.04,
        canvas.position.z
      );
      brushstroke.rotation.y = art.rotationY;
      this.interiorGroup.add(frame, canvas, brushstroke);
    });

    // Category-aware soft floor dressing makes residential and hospitality rooms feel occupied.
    if (
      layout.templateId === 'cafe' ||
      layout.templateId === 'restaurant' ||
      layout.templateId === 'hotel' ||
      layout.templateId === 'residential'
    ) {
      const rugWidth = Math.min(layout.width * 0.66, 7.4);
      const rugDepth = Math.min(layout.depth * 0.52, 5.4);
      const rugMaterial = new THREE.MeshStandardMaterial({
        color: layout.templateId === 'hotel' ? 0x4b4240 : 0x51463c,
        roughness: 0.98,
        metalness: 0.0,
      });
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(rugWidth, rugDepth), rugMaterial);
      rug.rotation.x = -Math.PI / 2;
      rug.position.set(0, 0.024, 0.15);
      rug.receiveShadow = true;
      const rugBorderMaterial = this.materials.brassAccent;
      const rugBorderParts = [
        [rugWidth, 0.035, 0, 0.045],
        [rugWidth, 0.035, 0, rugDepth - 0.045],
        [0.035, rugDepth, -rugWidth * 0.5 + 0.02, rugDepth * 0.5],
        [0.035, rugDepth, rugWidth * 0.5 - 0.02, rugDepth * 0.5],
      ];
      const rugBorders = rugBorderParts.map(([width, depth, x, z]) => {
        const border = new THREE.Mesh(
          new THREE.BoxGeometry(width, 0.012, depth),
          rugBorderMaterial
        );
        border.position.set(x, 0.038, z + 0.15);
        return border;
      });
      this.interiorGroup.add(rug, ...rugBorders);
    }

    // Four walls; the rear wall is segmented around the feature window for a real opening.
    const wallS = new THREE.Mesh(new THREE.BoxGeometry(layout.width, h, 0.35), wallMat);
    wallS.position.set(0, h / 2, hd);
    const wallW = new THREE.Mesh(new THREE.BoxGeometry(0.35, h, layout.depth), wallMat);
    wallW.position.set(-hw, h / 2, 0);
    const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.35, h, layout.depth), wallMat);
    wallE.position.set(hw, h / 2, 0);
    if (showFeatureWindow) {
      const openingBottom = featureWindowY - featureWindowHeight * 0.5;
      const openingTop = featureWindowY + featureWindowHeight * 0.5;
      const wallSideWidth = (layout.width - featureWindowWidth) * 0.5;
      const wallNLeft = new THREE.Mesh(new THREE.BoxGeometry(wallSideWidth, h, 0.35), wallMat);
      wallNLeft.position.set(-hw + wallSideWidth * 0.5, h * 0.5, -hd);
      const wallNRight = new THREE.Mesh(new THREE.BoxGeometry(wallSideWidth, h, 0.35), wallMat);
      wallNRight.position.set(hw - wallSideWidth * 0.5, h * 0.5, -hd);
      const wallNBottom = new THREE.Mesh(new THREE.BoxGeometry(featureWindowWidth, openingBottom, 0.35), wallMat);
      wallNBottom.position.set(0, openingBottom * 0.5, -hd);
      const wallNTop = new THREE.Mesh(new THREE.BoxGeometry(featureWindowWidth, h - openingTop, 0.35), wallMat);
      wallNTop.position.set(0, openingTop + (h - openingTop) * 0.5, -hd);
      this.interiorGroup.add(wallNLeft, wallNRight, wallNBottom, wallNTop);
    } else {
      const enclosedNorthWall = new THREE.Mesh(new THREE.BoxGeometry(layout.width, h, 0.35), wallMat);
      enclosedNorthWall.name = 'underground-enclosed-north-wall';
      enclosedNorthWall.position.set(0, h * 0.5, -hd);
      this.interiorGroup.add(enclosedNorthWall);
    }
    this.interiorGroup.add(wallS, wallW, wallE);

    // Framed exit doorway with brass trim
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x261d17, roughness: 0.6 });
    const frameMat = new THREE.MeshStandardMaterial({ color: layout.accentColor, metalness: 0.72, roughness: 0.32 });
    const door = new THREE.Mesh(new THREE.BoxGeometry(layout.exitDoor.w, 2.5, 0.14), doorMat);
    door.position.set(layout.exitDoor.x, 1.25, hd - 0.19);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(layout.exitDoor.w + 0.35, 0.18, 0.24), frameMat);
    lintel.position.set(layout.exitDoor.x, 2.55, hd - 0.2);
    this.interiorGroup.add(door, lintel);

    // Brass ceiling pendant lamp fixtures
    for (const lz of [-hd * 0.4, hd * 0.3]) {
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.28, 12),
        new THREE.MeshStandardMaterial({ color: 0xdfc389, emissive: 0xc6a667, emissiveIntensity: 1.4, roughness: 0.2 })
      );
      shade.position.set(0, h - 0.55, lz);
      this.interiorGroup.add(shade);
    }

    // Modular multi-part furniture: seating, cabinetry, desks, beds, display cases,
    // lamps, shelving and plants are built as reusable visual assemblies instead of boxes.
    for (const prop of layout.props) {
      const visual = this.createInteriorPropVisual(prop, layout.accentColor);
      if ((layout.templateId === 'residential' || layout.templateId === 'hotel') && prop.kind === 'bed') {
        visual.name = 'procedural-hotel-bed-placeholder';
      }
      if (layout.templateId === 'hotel' && prop.kind === 'reception') {
        visual.name = 'procedural-hotel-reception-placeholder';
      }
      if (layout.templateId === 'restaurant' && prop.kind === 'table') {
        visual.name = `procedural-restaurant-dining-placeholder-${prop.id}`;
      }
      if (layout.templateId === 'office' && ['o-rec', 'o-d1', 'o-d2', 'o-d3'].includes(prop.id)) {
        visual.name = `procedural-office-furniture-placeholder-${prop.id}`;
      }
      if ((layout.templateId === 'private-lounge' || layout.templateId === 'casino-lounge') &&
          (prop.kind === 'reception' || prop.kind === 'sofa' || prop.kind === 'table' ||
           prop.kind === 'chair' || prop.kind === 'shelf' || prop.kind === 'plinth' ||
           prop.kind === 'pillar' || prop.kind === 'lamp')) {
        visual.name = `procedural-private-lounge-placeholder-${prop.id}`;
      }
      this.interiorGroup.add(visual);
    }

    // Warm practical lighting follows bedroom lamps. These compact,
    // non-shadow-casting point sources sit beside each bed and are removed
    // with the streamed interior group when the player exits.
    const bedroomProps = layout.props.filter((prop) => prop.kind === 'bed');
    for (const bed of bedroomProps) {
      for (const side of [-1, 1]) {
        const bedsideLight = new THREE.PointLight(0xffd6a1, 5.5, 7.0, 1.8);
        bedsideLight.name = `bedside-practical-light-${bed.id}-${side < 0 ? 'left' : 'right'}`;
        bedsideLight.position.set(bed.x + side * Math.max(1.25, bed.w * 0.78), 1.62, bed.z - 0.72);
        bedsideLight.castShadow = false;
        this.interiorGroup.add(bedsideLight);
      }
    }
    if (layout.templateId === 'hotel') {
      const suiteCoveLight = new THREE.PointLight(0xffe3c2, 7.5, 13, 1.55);
      suiteCoveLight.name = 'hotel-suite-cove-light';
      suiteCoveLight.position.set(0, h - 0.35, 0.25);
      suiteCoveLight.castShadow = false;
      this.interiorGroup.add(suiteCoveLight);
    }
    if (layout.templateId === 'casino-lounge') {
      const chandelierRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.08, 0.055, 8, 40),
        this.materials.brassAccent
      );
      chandelierRing.name = 'casino-lounge-chandelier-ring';
      chandelierRing.rotation.x = Math.PI / 2;
      chandelierRing.position.set(0, h - 0.72, 0);
      this.interiorGroup.add(chandelierRing);

      const chandelierInnerRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.035, 8, 32),
        this.materials.brassAccent
      );
      chandelierInnerRing.name = 'casino-lounge-chandelier-inner-ring';
      chandelierInnerRing.rotation.x = Math.PI / 2;
      chandelierInnerRing.position.set(0, h - 0.91, 0);
      this.interiorGroup.add(chandelierInnerRing);

      const bulbMaterial = new THREE.MeshStandardMaterial({
        color: 0xffe6c2,
        emissive: 0xffb15c,
        emissiveIntensity: 2.2,
        roughness: 0.22,
      });
      for (let index = 0; index < 8; index++) {
        const angle = (index / 8) * Math.PI * 2;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), bulbMaterial);
        bulb.name = `casino-lounge-chandelier-bulb-${index + 1}`;
        bulb.position.set(Math.cos(angle) * 1.08, h - 0.83, Math.sin(angle) * 1.08);
        this.interiorGroup.add(bulb);
      }

      const chandelierLight = new THREE.PointLight(0xffd7a4, 8.5, 15, 1.65);
      chandelierLight.name = 'casino-lounge-chandelier-light';
      chandelierLight.position.set(0, h - 1.05, 0);
      chandelierLight.castShadow = false;
      this.interiorGroup.add(chandelierLight);

      for (const side of [-1, 1]) {
        const wallLight = new THREE.PointLight(0xffc98e, 2.2, 7.5, 1.8);
        wallLight.name = `casino-lounge-wall-light-${side}`;
        wallLight.position.set(side * (hw - 1.05), 2.45, 0);
        wallLight.castShadow = false;
        this.interiorGroup.add(wallLight);
      }
    }

    // Interior NPCs
    layout.npcs.forEach((slot, idx) => {
      const rig = createHumanRig({
        coatColor: idx === 0 ? 0x3b2f26 : 0x2a333f,
        trouserColor: 0x151618,
        accentColor: layout.accentColor,
        contactShadowTex: this.materials.contactShadow,
      });
      this.apply100StyleMocapToRig(rig);
      rig.root.position.set(slot.x, slot.pose === 'sit' ? -0.35 : 0, slot.z);
      rig.root.rotation.y = slot.yaw;
      if (slot.pose === 'sit') {
        rig.leftLeg.rotation.x = Math.PI * 0.45;
        rig.rightLeg.rotation.x = Math.PI * 0.45;
      }
      this.interiorGroup.add(rig.root);
      this.interiorNpcs.push({
        id: slot.id,
        name: slot.name,
        role: slot.role,
        greeting: slot.greeting,
        rig,
        x: slot.x,
        z: slot.z,
        yaw: slot.yaw,
        speed: 0,
        waypoints: [[slot.x, slot.z]],
        waypointIdx: 0,
        pose: slot.pose,
        lod: 'NEAR',
        walkPhase: 0,
      });
    });

    this.activeInterior = { building, layout, returnX, returnZ };
    this.attachPhotorealisticHotelRoom();
    this.attachPhotorealisticHotelLobby();
    this.attachPhotorealisticRestaurantDining();
    this.attachPhotorealisticUndergroundStation();
    this.attachPhotorealisticSafehouseControlWall();
    this.attachPhotorealisticOfficeInterior();
    this.attachPhotorealisticPrivateLounge();
    this.exteriorGroup.visible = false;
    this.vehicleLayerGroup.visible = false;
    if (this.irradianceVolume) this.irradianceVolume.grid.visible = false;
    this.interiorGroup.visible = true;
    this.skyDome.mesh.visible = false;
    this.scene.background = new THREE.Color(0x0c0d10);
    this.fog.density = 0.015;
    this.fog.color.set(0x0c0d10);
    this.interiorLightA.position.set(0, h - 0.9, -hd * 0.35);
    this.interiorLightA.intensity = 28;
    this.interiorLightB.position.set(0, h - 0.9, hd * 0.35);
    this.interiorLightB.intensity = 22;
    this.sunLight.intensity = 0.15;
    this.hemiLight.intensity = 0.42;

    this.player.x = layout.spawn.x;
    this.player.z = layout.spawn.z;
    this.player.yaw = layout.spawn.yaw;
    this.player.pitch = 0.08;
    this.playerRig.root.position.set(this.player.x, 0, this.player.z);
    this.playerRig.root.rotation.y = this.player.yaw;

    this.audio.playDoorTransition();
    this.audio.updateAmbience(this.settings.weather, true);
    this.callbacks.onEnterBuilding(building, layout);
    this.emitHudSnapshot();
  }

  public exitBuilding(): void {
    if (!this.activeInterior) return;
    const { building, returnX, returnZ } = this.activeInterior;
    const safe = resolveBuildingExitPoint(building, returnX, returnZ, this.allStreamedBuildings);
    this.activeInterior = null;
    this.activeInteriorHotelVisual = null;
    this.activeInteriorHotelLobbyVisual = null;
    this.activeInteriorRestaurantVisual = null;
    this.activeInteriorUndergroundVisual = null;
    this.activeInteriorSafehouseVisual = null;
    this.activeInteriorOfficeVisual = null;
    this.activeInteriorPrivateLoungeVisual = null;
    this.interiorGroup.visible = false;
    this.exteriorGroup.visible = true;
    this.vehicleLayerGroup.visible = true;
    if (this.irradianceVolume) this.irradianceVolume.grid.visible = true;
    this.skyDome.mesh.visible = true;
    this.interiorLightA.intensity = 0;
    this.interiorLightB.intensity = 0;
    this.player.x = safe.x;
    this.player.z = safe.z;
    this.playerRig.root.position.set(safe.x, 0, safe.z);
    this.updateAtmosphere(this.settings.gameTimeMinutes, this.settings.weather);
    this.audio.playDoorTransition();
    this.audio.updateAmbience(this.settings.weather, false);
    this.callbacks.onExitBuilding();
    this.emitHudSnapshot();
  }

  private exitBuildingImmediate(): void {
    if (!this.activeInterior) return;
    this.activeInterior = null;
    this.interiorGroup.visible = false;
    this.exteriorGroup.visible = true;
    this.vehicleLayerGroup.visible = true;
    if (this.irradianceVolume) this.irradianceVolume.grid.visible = true;
    this.skyDome.mesh.visible = true;
    this.interiorLightA.intensity = 0;
    this.interiorLightB.intensity = 0;
  }

  public setTitleMenuProgress(progress: number): void {
    this.titleMenuProgress = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  }

  public setMode(mode: 'title' | 'playing' | 'paused'): void {
    this.mode = mode;
    this.titleHeroScene.root.visible = mode === 'title';
    this.input.setActive(mode === 'playing');
    if (mode !== 'playing') {
      this.audio.updateVehicleAudio(false, 0, 0, false);
      this.player.vx = 0;
      this.player.vz = 0;
      document.exitPointerLock?.();
    } else {
      this.audio.updateAmbience(this.settings.weather, Boolean(this.activeInterior));
    }
  }

  public updateSettings(next: GameSettings): void {
    const graphicsChanged =
      next.graphicsPreset !== this.settings.graphicsPreset ||
      next.shadowQuality !== this.settings.shadowQuality ||
      next.renderScale !== this.settings.renderScale ||
      next.textureQuality !== this.settings.textureQuality ||
      next.viewDistance !== this.settings.viewDistance ||
      next.environmentDetail !== this.settings.environmentDetail ||
      next.weatherEffectsEnabled !== this.settings.weatherEffectsEnabled ||
      next.lightingQuality !== this.settings.lightingQuality;
    this.settings = next;
    this.input.updateConfig({
      keyBindings: next.keyBindings,
      mouseSensitivity: next.mouseSensitivity,
      gamepadSensitivity: next.gamepadSensitivity,
      gamepadDeadzone: next.gamepadDeadzone,
      invertY: next.invertY,
    });
    this.audio.applySettings(next.audio);
    this.audio.updateAmbience(next.weather, Boolean(this.activeInterior));
    if (graphicsChanged) this.applyGraphicsSettings(next);
    if (!this.activeInterior) {
      this.updateAtmosphere(next.gameTimeMinutes, next.weather);
    }
    this.emitHudSnapshot();
  }

  public toggleCameraMode(): CameraMode {
    if (this.vehicleRegistry.getActivePlayerVehicleId()) {
      this.vehicleRegistry.cycleVehicleCameraMode();
      this.emitHudSnapshot();
      return this.settings.cameraMode;
    }
    const next: CameraMode = this.settings.cameraMode === 'third-person' ? 'first-person' : 'third-person';
    this.settings = { ...this.settings, cameraMode: next };
    this.playerRig.root.visible = next === 'third-person';
    this.callbacks.onCameraModeSync?.(next);
    this.emitHudSnapshot();
    return next;
  }

  public setVirtualMove(dx: number, dz: number): void {
    this.input.setVirtualMove(dx, dz);
  }

  public addLookDelta(dx: number, dy: number): void {
    this.input.addLookDelta(dx, dy);
  }

  public triggerJump(): void {
    if (this.mode !== 'playing' || this.vehicleRegistry.getActivePlayerVehicleId() || !this.player.grounded) return;
    this.player.vy = 6.2;
    this.player.grounded = false;
  }

  public togglePlayerVehicleLights(): void {
    if (this.mode !== 'playing') return;
    const active = this.vehicleRegistry.getActivePlayerVehicle();
    if (!active) return;
    this.vehicleRegistry.toggleHeadlights(active.id);
    this.audio.playUiTick();
    this.emitHudSnapshot();
  }

  public triggerVehicleHorn(): void {
    if (this.mode !== 'playing' || !this.vehicleRegistry.getActivePlayerVehicleId()) return;
    this.audio.unlock();
    this.audio.playVehicleHorn();
  }

  public togglePlayerVehicleIndicator(side: 'left' | 'right'): void {
    if (this.mode !== 'playing') return;
    const active = this.vehicleRegistry.getActivePlayerVehicle();
    if (!active) return;
    const on = this.vehicleRegistry.toggleIndicator(side, active.id);
    this.audio.playIndicatorClick(on);
    this.emitHudSnapshot();
  }

  public customizePlayerVehicle(
    patch: Partial<Pick<VehicleCustomizationConfig, 'paintId' | 'wheelFinishId' | 'trimFinishId' | 'spoilerEnabled'>>
  ): VehicleCustomizationConfig | null {
    const targetId = this.vehicleRegistry.getActivePlayerVehicleId() ?? PLAYER_PRIMARY_VEHICLE_ID;
    const updated = this.vehicleRegistry.applyCustomization(targetId, patch);
    if (!updated) return null;
    const rig = this.vehicleRigs.get(targetId);
    if (rig) applyCustomizationToRig(rig, updated);
    this.emitHudSnapshot();
    return updated;
  }

  public getPlayerVehicleCustomization(): VehicleCustomizationConfig | null {
    const v =
      this.vehicleRegistry.getActivePlayerVehicle() ??
      this.vehicleRegistry.getVehicle(PLAYER_PRIMARY_VEHICLE_ID);
    return v ? { ...v.customization } : null;
  }

  public exportVehicleRecords(): PersistedVehicleRecord[] {
    return this.vehicleRegistry.exportPersistedVehicles(this.worldOrigin.lat, this.worldOrigin.lon);
  }

  public importVehicleRecords(records: PersistedVehicleRecord[] | undefined): void {
    if (!records || records.length === 0) return;
    this.vehicleRegistry.importPersistedVehicles(
      records,
      this.worldOrigin.lat,
      this.worldOrigin.lon,
      this.activeChunk.chunkId,
      this.buildingGrid
    );
    for (const v of this.vehicleRegistry.getAllVehicles()) {
      const rig = this.ensureVehicleRig(v);
      applyCustomizationToRig(rig, v.customization);
      syncVehicleRigVisuals(rig, v, false);
    }
    const active = this.vehicleRegistry.getActivePlayerVehicle();
    if (active) {
      this.playerRig.root.visible = false;
      this.player.x = active.x;
      this.player.z = active.z;
      this.player.yaw = active.yaw;
    }
    this.emitHudSnapshot();
  }

  private updateVehicleDoorInteraction(dt: number): void {
    const interaction = this.vehicleDoorInteraction;
    if (!interaction) return;
    const vehicle = this.vehicleRegistry.getVehicle(interaction.vehicleId);
    if (!vehicle) {
      this.vehicleDoorInteraction = null;
      this.playerRig.root.visible = this.settings.cameraMode === 'third-person';
      return;
    }

    const rig = this.ensureVehicleRig(vehicle);
    interaction.elapsed += Math.max(0, Math.min(dt, 0.08));
    const time = interaction.elapsed;

    if (!interaction.entered) {
      // Reach and pull the handle while the door is still closed, then release
      // the wrist as the door swings outward so the arm does not stretch away.
      const doorOpen = THREE.MathUtils.clamp((time - 0.5) / 0.24, 0, 1);
      setDriverDoorOpen(rig, doorOpen);
      rig.root.updateMatrixWorld(true);
      const handleWorld = rig.driverDoorHandle.getWorldPosition(new THREE.Vector3());
      const reachBlend = THREE.MathUtils.clamp((time - 0.08) / 0.25, 0, 1);
      const releaseBlend = THREE.MathUtils.smoothstep(doorOpen, 0.08, 0.26);
      solveTwoBoneArmIK(this.playerRig, handleWorld, 'left', reachBlend * (1 - releaseBlend));

      if (time >= 0.95) {
        if (this.vehicleRegistry.enterVehicle(vehicle.id, 'player')) {
          interaction.entered = true;
          this.player.x = vehicle.x;
          this.player.z = vehicle.z;
          this.player.yaw = vehicle.yaw;
          this.player.vx = 0;
          this.player.vz = 0;
          this.playerRig.root.visible = false;
          this.audio.playDoorTransition();
        } else {
          setDriverDoorOpen(rig, 0);
          this.vehicleDoorInteraction = null;
          this.playerRig.root.visible = this.settings.cameraMode === 'third-person';
        }
      }
    } else {
      const closeAmount = THREE.MathUtils.clamp((time - 1.06) / 0.3, 0, 1);
      setDriverDoorOpen(rig, 1 - closeAmount);
      if (time >= 1.36) {
        setDriverDoorOpen(rig, 0);
        this.vehicleDoorInteraction = null;
        this.emitHudSnapshot();
      }
    }
  }

  public triggerInteract(): void {
    if (this.mode !== 'playing') return;
    if (!this.currentInteraction) this.detectInteraction();
    if (!this.currentInteraction) return;
    this.audio.unlock();
    const act = this.currentInteraction;
    if (act.type === 'building-enter' && act.buildingId) {
      const b = this.allStreamedBuildings.find((item) => item.id === act.buildingId);
      if (b) this.enterBuilding(b);
    } else if (act.type === 'building-exit') {
      this.exitBuilding();
    } else if (act.type === 'elevator') {
      if (this.activeInterior && interactWithNearestInteriorElevator(this.interiorGroup, this.player.x, this.player.z)) {
        this.audio.playUiTick();
        this.detectInteraction();
        this.emitHudSnapshot();
      }
    } else if (act.type === 'npc' && act.npcId) {
      const pool = this.activeInterior ? this.interiorNpcs : this.exteriorNpcs;
      const npc = pool.find((n) => n.id === act.npcId);
      if (npc) {
        this.audio.playUiTick();
        this.startDialogueWithNpc(npc);
      }
    } else if (act.type === 'prop' && act.clueId) {
      this.audio.playUiTick();
      this.callbacks.onInspectClue?.(act.clueId);
    } else if (act.type === 'vehicle') {
      const driving = this.vehicleRegistry.getActivePlayerVehicle();
      if (driving) {
        const res = this.vehicleRegistry.exitPlayerVehicle(this.buildingGrid);
        if (res.exited) {
          this.player.x = res.x;
          this.player.z = res.z;
          this.player.vx = 0;
          this.player.vz = 0;
          this.playerRig.root.position.set(res.x, 0, res.z);
          this.playerRig.root.visible = this.settings.cameraMode === 'third-person';
          this.audio.updateVehicleAudio(false, 0, 0, false);
          this.audio.playDoorTransition();
        }
      } else {
        const targetId = act.id || PLAYER_PRIMARY_VEHICLE_ID;
        const targetVehicle = this.vehicleRegistry.getVehicle(targetId);
        if (targetVehicle && !this.vehicleDoorInteraction) {
          const rightX = Math.cos(targetVehicle.yaw);
          const rightZ = -Math.sin(targetVehicle.yaw);
          const forwardX = -Math.sin(targetVehicle.yaw);
          const forwardZ = -Math.cos(targetVehicle.yaw);
          const approachX = targetVehicle.x + rightX * 1.22 + forwardX * 0.06;
          const approachZ = targetVehicle.z + rightZ * 1.22 + forwardZ * 0.06;
          const doorRig = this.ensureVehicleRig(targetVehicle);
          setDriverDoorOpen(doorRig, 0);
          this.player.x = approachX;
          this.player.z = approachZ;
          this.player.y = 0;
          this.player.vx = 0;
          this.player.vy = 0;
          this.player.vz = 0;
          this.player.yaw = targetVehicle.yaw;
          this.player.moving = false;
          this.playerRig.root.position.set(approachX, 0, approachZ);
          this.playerRig.root.rotation.y = targetVehicle.yaw;
          this.playerRig.root.visible = this.settings.cameraMode === 'third-person';
          this.vehicleDoorInteraction = { vehicleId: targetVehicle.id, elapsed: 0, entered: false };
        }
      }
      this.emitHudSnapshot();
    }
  }

  private async preloadPhotorealisticAssets(): Promise<void> {
    // Character GLBs are intentionally excluded: the third-party source files have not
    // passed a full-body mesh/rig audit and previously replaced complete NPC rigs at FAR LOD.
    // Keep the same complete, tested procedural humanoid rig visible at every distance.
    const assetIds = [
      'vehicle-london-double-decker',
      'building-realistic-city',
      'building-victorian-townhouse',
      'building-modern-office',
      'building-retail-storefront',
      'landmark-elizabeth-tower',
      'transport-thames-passenger-boat',
      'landmark-buckingham-palace',
      'landmark-palace-of-westminster',
      'landmark-westminster-abbey',
      'landmark-national-gallery',
      'landmark-vauxhall-headquarters',
      'landmark-london-eye',
      'landmark-tower-bridge',
      'interior-hotel-room',
      'interior-hotel-lobby',
      'interior-restaurant-dining',
      'interior-underground-station',
      'interior-safehouse-control-wall',
      'interior-modern-office',
      'interior-private-lounge',
      'street-victorian-lamp',
      'street-park-bench',
    ] as const;

    const results = await Promise.all(
      assetIds.map(async (id) => {
        try {
          return await this.assetPipeline.load(id);
        } catch {
          return null;
        }
      })
    );

    if (this.disposed) return;

    for (const result of results) {
      if (!result) continue;

      // Preserve source and failure diagnostics on each mounted visual.
      // The London hotel LOD is generated locally during dev/build and served
      // same-origin, avoiding a runtime dependency on a third-party model CDN.
      result.object.userData.assetId = result.id;
      result.object.userData.assetSource = result.source;
      result.object.userData.visualFidelity =
        result.source === 'gltf' ? 'imported-gltf' : 'procedural-fallback';
      if (result.error) result.object.userData.assetLoadError = result.error;

      // Keep the procedural OSM facade renderer canonical until a real city
      // building GLB has passed runtime and visual verification.
      if (result.id === 'building-realistic-city' && result.source !== 'gltf') continue;

      result.object.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry) this.sharedGeometries.add(mesh.geometry);
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : mesh.material
            ? [mesh.material]
            : [];
        materials.forEach((material) => this.sharedMaterials.add(material));
      });

      if (result.id.startsWith('character-')) {
        this.highDetailCharacterTemplates.push(result.object);
        this.highDetailCharacterAnimationClips.push(result.animations ?? []);
      } else if (result.id === 'vehicle-london-double-decker' && result.source === 'gltf') {
        this.highDetailLondonBusTemplate = result.object;
      } else if (result.id === 'building-realistic-city') {
        this.highDetailBuildingTemplate = result.object;
      } else if (result.id === 'building-victorian-townhouse' && result.source === 'gltf') {
        this.highDetailResidentialTemplate = result.object;
      } else if (result.id === 'building-modern-office' && result.source === 'gltf') {
        this.highDetailOfficeTemplate = result.object;
      } else if (result.id === 'building-retail-storefront' && result.source === 'gltf') {
        this.highDetailRetailTemplate = result.object;
      } else if (result.id === 'landmark-elizabeth-tower' && result.source === 'gltf') {
        this.highDetailLondonLandmarkTemplate = result.object;
      } else if (result.id === 'transport-thames-passenger-boat' && result.source === 'gltf') {
        this.highDetailThamesBoatTemplate = result.object;
      } else if (result.id === 'landmark-buckingham-palace' && result.source === 'gltf') {
        this.highDetailBuckinghamTemplate = result.object;
      } else if (result.id === 'landmark-vauxhall-headquarters' && result.source === 'gltf') {
        this.highDetailVauxhallTemplate = result.object;
      } else if (result.id === 'landmark-palace-of-westminster' && result.source === 'gltf') {
        this.highDetailWestminsterTemplate = result.object;
      } else if (result.id === 'landmark-westminster-abbey' && result.source === 'gltf') {
        this.highDetailWestminsterAbbeyTemplate = result.object;
      } else if (result.id === 'landmark-national-gallery' && result.source === 'gltf') {
        this.highDetailNationalGalleryTemplate = result.object;
      } else if (result.id === 'landmark-london-eye' && result.source === 'gltf') {
        this.highDetailLondonEyeTemplate = result.object;
      } else if (result.id === 'landmark-tower-bridge' && result.source === 'gltf') {
        this.highDetailTowerBridgeTemplate = result.object;
      } else if (result.id === 'interior-hotel-room') {
        this.highDetailHotelRoomTemplate = result.object;
      } else if (result.id === 'interior-hotel-lobby' && result.source === 'gltf') {
        this.highDetailHotelLobbyTemplate = result.object;
      } else if (result.id === 'interior-restaurant-dining' && result.source === 'gltf') {
        this.highDetailRestaurantDiningTemplate = result.object;
      } else if (result.id === 'interior-underground-station' && result.source === 'gltf') {
        this.highDetailUndergroundStationTemplate = result.object;
      } else if (result.id === 'interior-safehouse-control-wall' && result.source === 'gltf') {
        this.highDetailSafehouseControlWallTemplate = result.object;
      } else if (result.id === 'interior-modern-office' && result.source === 'gltf') {
        this.highDetailOfficeInteriorTemplate = result.object;
      } else if (result.id === 'interior-private-lounge' && result.source === 'gltf') {
        this.highDetailPrivateLoungeTemplate = result.object;
      } else if (result.id === 'street-victorian-lamp') {
        this.highDetailStreetLampTemplate = result.object;
      } else if (result.id === 'street-park-bench') {
        this.highDetailParkBenchTemplate = result.object;
      }
    }

    this.attachPhotorealisticNpcVisuals();
    this.attachPhotorealisticBuildingAssets();
    this.attachPhotorealisticLondonLandmark();
    this.attachPhotorealisticThamesBoats();
    this.attachPhotorealisticBuckinghamPalace();
    this.attachPhotorealisticWestminsterPalace();
    this.attachPhotorealisticWestminsterAbbey();
    this.attachPhotorealisticNationalGallery();
    this.attachPhotorealisticVauxhallHeadquarters();
    this.attachPhotorealisticLondonEye();
    this.attachPhotorealisticTowerBridge();
    this.attachPhotorealisticStreetAssets();
    this.attachPhotorealisticHotelRoom();
    this.attachPhotorealisticHotelLobby();
    this.attachPhotorealisticRestaurantDining();
    this.attachPhotorealisticUndergroundStation();
    this.attachPhotorealisticSafehouseControlWall();
    this.attachPhotorealisticOfficeInterior();
    this.attachPhotorealisticPrivateLounge();
    if (this.highDetailLondonBusTemplate) {
      this.londonEnvironment?.replaceBusModel(this.highDetailLondonBusTemplate);
    }
    for (const vehicle of this.vehicleRegistry.getAllVehicles()) {
      this.ensureFarVehicleVisual(vehicle);
    }
  }

  private createNormalizedAssetVisual(
    template: THREE.Object3D,
    targetSize: number,
    measureLength = false
  ): THREE.Group {
    const model = cloneSkinnedScene(template);
    model.updateMatrixWorld(true);
    const initialBounds = new THREE.Box3().setFromObject(model);
    const initialSize = initialBounds.getSize(new THREE.Vector3());
    const measuredSize = measureLength
      ? Math.max(initialSize.x, initialSize.z)
      : initialSize.y;

    if (initialBounds.isEmpty() || !Number.isFinite(measuredSize) || measuredSize <= 0.001) {
      return new THREE.Group();
    }

    model.scale.multiplyScalar(targetSize / measuredSize);
    model.updateMatrixWorld(true);
    const normalizedBounds = new THREE.Box3().setFromObject(model);
    const center = normalizedBounds.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= normalizedBounds.min.y;

    const root = new THREE.Group();
    root.add(model);
    return root;
  }

  private attachPhotorealisticNpcVisuals(): void {
    // Deliberately disabled. The production procedural humanoid is complete and
    // remains the canonical model at every LOD until imported GLBs pass a body audit.
  }

  private clearCharacterAnimationRuntimes(): void {
    for (const npc of this.exteriorNpcs) {
      disposeHumanRig(npc.rig);
    }
    for (const npc of this.interiorNpcs) {
      disposeHumanRig(npc.rig);
    }
    for (const runtime of this.farCharacterAnimationMixers.values()) {
      runtime.mixer.stopAllAction();
      runtime.mixer.uncacheRoot(runtime.root);
    }
    this.farCharacterAnimationMixers.clear();
    this.exteriorNpcs = [];
    this.interiorNpcs = [];
  }

  private updateFarCharacterAnimation(
    npcId: string,
    requestedState: 'idle' | 'walk' | 'run' | 'sit' | 'greet' | 'talk',
    deltaSeconds: number
  ): void {
    const rig = this.farCharacterAnimationMixers.get(npcId);
    if (!rig) return;

    const matches = (state: string) =>
      rig.actions.get(state) ??
      Array.from(rig.actions.entries()).find(([name]) => name.includes(state))?.[1] ??
      null;
    const nextAction =
      matches(requestedState) ??
      (requestedState === 'talk' ? matches('converse') : null) ??
      (requestedState === 'greet' ? matches('wave') : null) ??
      matches('idle') ??
      rig.actions.values().next().value ??
      null;

    if (nextAction && nextAction !== rig.activeAction) {
      nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.22).play();
      rig.activeAction?.fadeOut(0.22);
      rig.activeAction = nextAction;
    }
    rig.mixer.update(Math.max(0, Math.min(deltaSeconds, 0.1)));
  }

  private attachPhotorealisticLondonLandmark(): void {
    if (!this.londonEnvironment || !this.highDetailLondonLandmarkTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('elizabeth-tower') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailLondonLandmarkTemplate, 99);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-elizabeth-tower';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-elizabeth-tower';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticThamesBoats(): void {
    if (!this.londonEnvironment || !this.highDetailThamesBoatTemplate) return;
    for (const name of ['thames-river-bus-west', 'thames-river-bus-east']) {
      const boatGroup = this.londonEnvironment.group.getObjectByName(name) as THREE.Group | undefined;
      if (!boatGroup || boatGroup.userData.highDetailAssetMounted) continue;
      const visual = this.createNormalizedAssetVisual(this.highDetailThamesBoatTemplate, 13.2, true);
      if (visual.children.length === 0) continue;
      visual.name = 'high-detail-thames-passenger-boat';
      visual.userData.assetId = 'transport-thames-passenger-boat';
      visual.userData.assetSource = 'generated-original-glb';
      visual.userData.visualFidelity = 'imported-pbr-glb';
      boatGroup.children.slice().forEach((child) => {
        child.visible = false;
      });
      boatGroup.add(visual);
      boatGroup.userData.highDetailAssetMounted = true;
    }
  }

  private attachPhotorealisticBuckinghamPalace(): void {
    if (!this.londonEnvironment || !this.highDetailBuckinghamTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('buckingham-palace') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;
    const visual = this.createNormalizedAssetVisual(this.highDetailBuckinghamTemplate, 39.5);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-buckingham-palace';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-buckingham-palace';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticWestminsterPalace(): void {
    if (!this.londonEnvironment || !this.highDetailWestminsterTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('palace-of-westminster') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;
    const visual = this.createNormalizedAssetVisual(this.highDetailWestminsterTemplate, 57.6);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-palace-of-westminster';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-palace-of-westminster';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticNationalGallery(): void {
    if (!this.londonEnvironment || !this.highDetailNationalGalleryTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('national-gallery') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;
    const visual = this.createNormalizedAssetVisual(this.highDetailNationalGalleryTemplate, 31.2);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-national-gallery';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-national-gallery';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticWestminsterAbbey(): void {
    if (!this.londonEnvironment || !this.highDetailWestminsterAbbeyTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('westminster-abbey') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;
    const visual = this.createNormalizedAssetVisual(this.highDetailWestminsterAbbeyTemplate, 59.5);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-westminster-abbey';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-westminster-abbey';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticVauxhallHeadquarters(): void {
    if (!this.londonEnvironment || !this.highDetailVauxhallTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('mi6-headquarters') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;
    const visual = this.createNormalizedAssetVisual(this.highDetailVauxhallTemplate, 53.5);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-vauxhall-headquarters';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-vauxhall-headquarters';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticLondonEye(): void {
    if (!this.londonEnvironment || !this.highDetailLondonEyeTemplate) return;
    const rotor = this.londonEnvironment.group.getObjectByName('london-eye-rotor') as THREE.Group | undefined;
    if (!rotor || rotor.userData.highDetailAssetMounted) return;

    // Keep the original rotor pivot and update loop. The imported GLB contains
    // only the wheel/spokes/capsules, so it rotates with the existing motor
    // while the procedural support legs and boarding platform remain static.
    const visual = cloneSkinnedScene(this.highDetailLondonEyeTemplate) as THREE.Group;
    visual.name = 'high-detail-london-eye-wheel';
    visual.position.set(0, 0, 0);
    visual.rotation.set(0, 0, 0);
    visual.scale.set(1, 1, 1);
    visual.userData.assetId = 'landmark-london-eye';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    rotor.children.slice().forEach((child) => {
      child.visible = false;
    });
    rotor.add(visual);
    rotor.userData.highDetailAssetMounted = true;
  }

  private attachPhotorealisticTowerBridge(): void {
    if (!this.londonEnvironment || !this.highDetailTowerBridgeTemplate) return;
    const placeholder = this.londonEnvironment.group.getObjectByName('tower-bridge') as THREE.Group | undefined;
    if (!placeholder || placeholder.userData.highDetailAssetMounted) return;

    // Measure the longest horizontal axis so the asset follows the source
    // OSM/anchor span without changing the centre or bridge heading.
    const visual = this.createNormalizedAssetVisual(this.highDetailTowerBridgeTemplate, 244, true);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-tower-bridge';
    visual.position.copy(placeholder.position);
    visual.rotation.copy(placeholder.rotation);
    visual.userData.assetId = 'landmark-tower-bridge';
    visual.userData.assetSource = 'generated-original-glb';
    visual.userData.visualFidelity = 'imported-pbr-glb';
    placeholder.userData.highDetailAssetMounted = true;
    placeholder.visible = false;
    this.londonEnvironment.group.add(visual);
  }

  private attachPhotorealisticBuildingAssets(): void {
    this.updatePhotorealisticBuildingLod();
  }

  private getPhotorealisticBuildingTemplate(record: BuildingVisualRecord): THREE.Object3D | null {
    if (record.category === 'hotel') return this.highDetailBuildingTemplate;
    if (record.category === 'residential') return this.highDetailResidentialTemplate;
    if (record.category === 'office') return this.highDetailOfficeTemplate;
    if (record.category === 'retail' || record.category === 'commercial') return this.highDetailRetailTemplate;
    return null;
  }

  private updatePhotorealisticBuildingLod(): void {
    const showDetails = this.settings.environmentDetail !== 'low';
    const allowImportedLod = !this.activeInterior && showDetails;
    // Select across every loaded chunk, not six per chunk. This is a global
    // near-player budget so streaming more districts cannot multiply GLB draw calls.
    const eligibleRecords = allowImportedLod
      ? this.buildingVisualBatches.flatMap((batch) =>
          batch.entries
            .filter((entry) => this.getPhotorealisticBuildingTemplate(entry.record) !== null)
            .map((entry) => entry.record)
        )
      : [];
    const selectedRecords = selectNearestBuildingVisualRecords(
      eligibleRecords,
      this.player.x,
      this.player.z,
      6,
      90
    );
    const selectedIds = new Set(selectedRecords.map((record) => record.osmId));

    for (const batch of this.buildingVisualBatches) {
      for (const entry of batch.entries) {
        const selected = selectedIds.has(entry.record.osmId);
        const distance = Math.hypot(
          entry.record.center[0] - this.player.x,
          entry.record.center[1] - this.player.z
        );
        let visual = entry.visual;

        if (selected && !visual) {
          const template = this.getPhotorealisticBuildingTemplate(entry.record);
          if (template) {
            const isRetailFrontage =
              entry.record.category === 'retail' || entry.record.category === 'commercial';
            const created = isRetailFrontage
              ? this.createNormalizedAssetVisual(template, entry.record.width, true)
              : this.createNormalizedAssetVisual(template, entry.record.height);
            if (created.children.length > 0) {
              created.name = `building-high-detail-lod-${entry.record.osmId}`;
              created.visible = false;
              created.position.set(entry.record.center[0], 0, entry.record.center[1]);
              created.rotation.y = entry.record.yaw;
              created.traverse((node) => {
                const mesh = node as THREE.Mesh;
                if (!mesh.isMesh) return;
                mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
                mesh.receiveShadow = true;
              });
              entry.record.sourceObjects.forEach((source) => {
                source.userData.photorealisticLodLinked = true;
              });
              entry.visual = created;
              batch.chunkGroup.add(created);
              visual = created;
            }
          }
        }

        if (!selected && visual) {
          batch.chunkGroup.remove(visual);
          entry.visual = null;
          visual = null;
        }

        const useHighDetailVisual = selected && Boolean(visual) && distance >= 90;
        if (visual) visual.visible = useHighDetailVisual;

        for (const source of entry.record.sourceObjects) {
          const decorative = Boolean(source.userData.photorealisticDetailObject);
          source.userData.photorealisticLodLinked = Boolean(selected && visual);
          source.visible = !useHighDetailVisual && (!decorative || showDetails);
        }
      }
    }
  }

  private attachPhotorealisticStreetAssets(): void {
    for (const batch of this.streetVisualBatches) {
      if (this.highDetailStreetLampTemplate && !batch.lampsAttached) {
        batch.lampsAttached = true;
        const stride = Math.max(1, Math.ceil(batch.lamps.length / 4));
        const placements = batch.lamps.filter((_, index) => index % stride === 0).slice(0, 4);
        const group = new THREE.Group();
        group.name = 'high-detail-victorian-street-lamps';

        for (const placement of placements) {
          const visual = this.createNormalizedAssetVisual(this.highDetailStreetLampTemplate, 4.8);
          if (visual.children.length === 0) continue;
          visual.position.set(placement.x, 0, placement.z);
          visual.rotation.y = placement.yaw;
          visual.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
            mesh.receiveShadow = true;
          });
          group.add(visual);
        }

        if (group.children.length > 0) {
          for (const name of ['lamps-base', 'lamps-pole', 'lamps-glass', 'lamps-cap']) {
            const fallback = batch.streetGroup.getObjectByName(name);
            if (fallback) fallback.visible = false;
          }
          batch.streetGroup.add(group);
        }
      }

      if (this.highDetailParkBenchTemplate && !batch.benchesAttached) {
        batch.benchesAttached = true;
        const stride = Math.max(1, Math.ceil(batch.benches.length / 4));
        const placements = batch.benches.filter((_, index) => index % stride === 0).slice(0, 4);
        const group = new THREE.Group();
        group.name = 'high-detail-park-benches';

        for (const placement of placements) {
          const visual = this.createNormalizedAssetVisual(this.highDetailParkBenchTemplate, 1.9, true);
          if (visual.children.length === 0) continue;
          visual.position.set(placement.x, 0, placement.z);
          visual.rotation.y = placement.yaw;
          visual.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
            mesh.receiveShadow = true;
          });
          group.add(visual);
        }

        if (group.children.length > 0) {
          for (const name of ['benches-seat', 'benches-back']) {
            const fallback = batch.streetGroup.getObjectByName(name);
            if (fallback) fallback.visible = false;
          }
          batch.streetGroup.add(group);
        }
      }
    }
  }

  private attachPhotorealisticHotelRoom(): void {
    if (!this.activeInterior || !['hotel', 'residential'].includes(this.activeInterior.layout.templateId)) return;
    if (!this.highDetailHotelRoomTemplate || this.activeInteriorHotelVisual) return;

    const bed = this.activeInterior.layout.props.find((prop) => prop.kind === 'bed');
    if (!bed) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailHotelRoomTemplate, 1.55);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-hotel-bedroom-set';
    visual.position.set(bed.x, 0, bed.z);
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    const placeholder = this.interiorGroup.getObjectByName('procedural-hotel-bed-placeholder');
    if (placeholder) placeholder.visible = false;
    this.activeInteriorHotelVisual = visual;
    this.interiorGroup.add(visual);
  }

  private attachPhotorealisticHotelLobby(): void {
    if (!this.activeInterior || this.activeInterior.layout.templateId !== 'hotel') return;
    if (!this.highDetailHotelLobbyTemplate || this.activeInteriorHotelLobbyVisual) return;

    const layout = this.activeInterior.layout;
    if (!layout.props.some((prop) => prop.kind === 'reception')) return;

    // The authored lobby set occupies the front public zone. The existing
    // procedural guest bedroom remains separate at the rear of this room.
    const visual = this.createNormalizedAssetVisual(this.highDetailHotelLobbyTemplate, 3.45);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-london-hotel-lobby-set';
    visual.position.set(-0.45, 0, -layout.depth * 0.5 + 3.2);
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    const receptionProp = layout.props.find((prop) => prop.kind === 'reception');
    const placeholder = this.interiorGroup.getObjectByName('procedural-hotel-reception-placeholder');
    // Keep the authored prop and its physical evidence visible when a mission
    // clue is attached to the hotel ledger/reception surface.
    if (placeholder && !receptionProp?.investigationClueId) placeholder.visible = false;
    this.activeInteriorHotelLobbyVisual = visual;
    this.interiorGroup.add(visual);
  }

  private attachPhotorealisticRestaurantDining(): void {
    if (!this.activeInterior || this.activeInterior.layout.templateId !== 'restaurant') return;
    if (!this.highDetailRestaurantDiningTemplate || this.activeInteriorRestaurantVisual) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailRestaurantDiningTemplate, 7.9, true);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-london-restaurant-dining-set';
    visual.position.set(0, 0, 0);
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    // Replace the four generic table clusters only when the authored PBR set
    // has loaded. The host desk, back counter, room shell and NPCs remain intact.
    for (const child of this.interiorGroup.children) {
      if (child.name.startsWith('procedural-restaurant-dining-placeholder-')) {
        child.visible = false;
      }
    }
    this.activeInteriorRestaurantVisual = visual;
    this.interiorGroup.add(visual);
  }

  private attachPhotorealisticUndergroundStation(): void {
    if (!this.activeInterior || this.activeInterior.layout.templateId !== 'underground') return;
    if (!this.highDetailUndergroundStationTemplate || this.activeInteriorUndergroundVisual) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailUndergroundStationTemplate, 8.4, true);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-london-underground-concourse-set';
    visual.position.set(0, 0, 0);
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    // The elevator and structural pillars stay attached to the interactive
    // room. Authored concourse furniture replaces only its generic props.
    const replacedIds = new Set([
      'u-ticket-hall-counter',
      'u-information-desk',
      'u-platform-bench-left',
      'u-platform-bench-right',
      'u-route-map',
      'u-help-point',
    ]);
    for (const child of this.interiorGroup.children) {
      if (replacedIds.has(child.name.replace('interior-prop-', ''))) {
        child.visible = false;
      }
    }
    this.activeInteriorUndergroundVisual = visual;
    this.interiorGroup.add(visual);
  }

  private attachPhotorealisticSafehouseControlWall(): void {
    if (!this.activeInterior || this.activeInterior.layout.templateId !== 'safehouse') return;
    if (!this.highDetailSafehouseControlWallTemplate || this.activeInteriorSafehouseVisual) return;

    const layout = this.activeInterior.layout;
    const storageWall = layout.props.find((prop) => prop.id === 'safe-storage-wall');
    if (!storageWall) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailSafehouseControlWallTemplate, 8.5, true);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-safehouse-operations-control-wall';
    visual.position.set(storageWall.x, 0, storageWall.z);
    visual.rotation.y = 0;
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    // The central briefing table and its live investigation clues are kept.
    const placeholder = this.interiorGroup.getObjectByName('interior-prop-safe-storage-wall');
    if (placeholder) placeholder.visible = false;
    this.activeInteriorSafehouseVisual = visual;
    this.interiorGroup.add(visual);
  }

  private attachPhotorealisticOfficeInterior(): void {
    if (!this.activeInterior || this.activeInterior.layout.templateId !== 'office') return;
    if (!this.highDetailOfficeInteriorTemplate || this.activeInteriorOfficeVisual) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailOfficeInteriorTemplate, 7.85, true);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-london-executive-office-interior';
    visual.position.set(0, 0, -0.4);
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    // Keep the room shell, NPCs and clue-bearing campaign desks intact if
    // the asset cannot load. Hide only their generic furniture duplicates.
    const cluePropIds = new Set(
      this.activeInterior.layout.props
        .filter((prop) => Boolean(prop.investigationClueId))
        .map((prop) => prop.id)
    );
    for (const child of this.interiorGroup.children) {
      if (!child.name.startsWith('procedural-office-furniture-placeholder-')) continue;
      const propId = child.name.replace('procedural-office-furniture-placeholder-', '');
      // Campaign evidence props keep their physical clue dressing; ordinary
      // duplicate furniture is replaced by the authored office GLB.
      if (!cluePropIds.has(propId)) child.visible = false;
    }
    this.activeInteriorOfficeVisual = visual;
    this.interiorGroup.add(visual);
  }

  private attachPhotorealisticPrivateLounge(): void {
    if (!this.activeInterior || !['private-lounge', 'casino-lounge'].includes(this.activeInterior.layout.templateId)) return;
    if (!this.highDetailPrivateLoungeTemplate || this.activeInteriorPrivateLoungeVisual) return;

    const visual = this.createNormalizedAssetVisual(this.highDetailPrivateLoungeTemplate, 8.0, true);
    if (visual.children.length === 0) return;
    visual.name = 'high-detail-london-private-members-salon';
    visual.position.set(0, 0, -0.1);
    visual.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
      mesh.receiveShadow = true;
    });

    // Decorative architectural salon furniture only; no wagering or betting
    // equipment is created. NPCs and the room's interactive exit remain intact.
    for (const child of this.interiorGroup.children) {
      if (child.name.startsWith('procedural-private-lounge-placeholder-') ||
          child.name.startsWith('casino-lounge-chandelier-')) {
        child.visible = false;
      }
    }
    this.activeInteriorPrivateLoungeVisual = visual;
    this.interiorGroup.add(visual);
  }

  private ensureFarVehicleVisual(vehicle: VehicleEntityState): THREE.Group {
    const existing = this.farVehicleVisuals.get(vehicle.id);
    if (existing) return existing;
    const visual = createFarVehicleVisual(vehicle);
    this.farVehicleVisuals.set(vehicle.id, visual);
    this.vehicleLayerGroup.add(visual);
    return visual;
  }

  private refreshParkedTraffic(): void {
    if (this.activeInterior || this.disposed) return;

    const parkingRadius = 165;
    const retentionRadius = parkingRadius + 35;
    const allVehicles = this.vehicleRegistry.getAllVehicles();

    // Remove cars that have fallen well outside the moving local population bubble.
    for (const vehicle of allVehicles) {
      if (!vehicle.id.startsWith('parked_')) continue;
      if (Math.hypot(vehicle.x - this.player.x, vehicle.z - this.player.z) <= retentionRadius) continue;
      const rig = this.vehicleRigs.get(vehicle.id);
      if (rig) {
        this.vehicleLayerGroup.remove(rig.root);
        disposeVehicleRig(rig);
        this.vehicleRigs.delete(vehicle.id);
      }
      const farVisual = this.farVehicleVisuals.get(vehicle.id);
      if (farVisual) {
        this.vehicleLayerGroup.remove(farVisual);
        disposeFarVehicleVisual(farVisual);
        this.farVehicleVisuals.delete(vehicle.id);
      }
      this.vehicleRegistry.removeVehicle(vehicle.id);
    }

    const currentVehicles = this.vehicleRegistry.getAllVehicles();
    const parkedCount = currentVehicles.filter((vehicle) => vehicle.id.startsWith('parked_')).length;
    const remainingBudget = Math.max(0, 26 - parkedCount);
    if (remainingBudget === 0 || this.streamedRoadsByChunk.size === 0) return;

    // All stored adjacent roads have already been reprojected to the active world origin.
    // Deduplicate by OSM ID so a shared boundary cannot spawn duplicate kerbside cars.
    const seenOsmIds = new Set<number>();
    const loadedRoads = Array.from(this.streamedRoadsByChunk.values()).flat().filter((road) => {
      if (seenOsmIds.has(road.osmId)) return false;
      seenOsmIds.add(road.osmId);
      return true;
    });
    if (loadedRoads.length === 0) return;

    const trafficChunk: WorldChunkData = {
      ...this.activeChunk,
      roads: loadedRoads,
      waterAreas: this.streamedSurfaceWaterAreas,
    };
    const parkedCars = createParkedVehiclesForChunk(
      trafficChunk,
      this.roadGraph,
      this.buildingGrid,
      this.player.x,
      this.player.z,
      this.settings.gameTimeMinutes,
      this.settings.weather,
      currentVehicles,
      { maxVehicles: remainingBudget, radiusMeters: parkingRadius, playerClearanceMeters: 10 }
    );
    for (const parkedCar of parkedCars) {
      this.vehicleRegistry.registerVehicle(parkedCar);
      // Visuals are created lazily from the current distance LOD in the frame loop.
    }
  }

  private ensureVehicleRig(vehicle: VehicleEntityState): ArticulatedVehicleRig {
    const existing = this.vehicleRigs.get(vehicle.id);
    if (existing) return existing;
    const rig = createArticulatedVehicleRig(vehicle, this.materials.contactShadow);
    this.vehicleRigs.set(vehicle.id, rig);
    this.vehicleLayerGroup.add(rig.root);
    return rig;
  }

  private clearAllVehicleRigs(): void {
    for (const rig of this.vehicleRigs.values()) {
      this.vehicleLayerGroup.remove(rig.root);
      disposeVehicleRig(rig);
    }
    this.vehicleRigs.clear();
    for (const visual of this.farVehicleVisuals.values()) {
      this.vehicleLayerGroup.remove(visual);
      disposeFarVehicleVisual(visual);
    }
    this.farVehicleVisuals.clear();
  }

  private startDialogueWithNpc(npc: ActiveNpc): void {
    const profile = npc.profileId ? this.npcProfiles.find((p) => p.id === npc.profileId) : undefined;
    let entity = this.npcSim.getEntity(npc.id);
    if (!entity) {
      // Interior NPCs register lazily into the simulation controller for unified branching dialogue
      entity = {
        id: npc.id,
        profileId: npc.profileId,
        name: npc.name,
        role: npc.role,
        category: 'commercial',
        isImportant: Boolean(npc.profileId),
        chunkId: this.activeChunk.chunkId,
        appearance: { coatColor: 0x3b2f26, trouserColor: 0x151618, skinColor: 0xd8b499, hairColor: 0x26211e },
        x: npc.x,
        z: npc.z,
        yaw: npc.yaw,
        targetYaw: npc.yaw,
        baseSpeed: 0,
        speed: 0,
        lifecycle: 'ACTIVE',
        behaviour: 'standing',
        previousBehaviour: null,
        animation: npc.pose === 'sit' ? 'sit' : 'idle',
        animationBlend: 0,
        walkPhase: 0,
        lod: 'NEAR',
        interactable: true,
        activityLabel: this.activeInterior ? `Inside ${this.activeInterior.layout.buildingName}` : 'On duty',
        destinationId: null,
        previousDestinationId: null,
        path: [],
        pathIdx: 0,
        pathFailedCount: 0,
        decisionCooldown: 99,
        stateTimer: 0,
        waitTimer: 99,
        conversationPartnerId: null,
        conversationCooldown: 99,
        greetingTimer: 0,
        animAccum: 0,
        decisionAccum: 0,
        environment: {
          chunkId: this.activeChunk.chunkId,
          regionId: this.activeChunk.regionId,
          gameTimeMinutes: this.settings.gameTimeMinutes,
          weather: this.settings.weather,
          sheltered: true,
          insideBuildingId: this.activeInterior?.building.id ?? null,
        },
        flags: {},
        error: null,
      };
      this.npcSim.registerEntity(entity);
    }

    this.npcSim.beginPlayerInteraction(entity.id, this.player.x, this.player.z);
    this.activeDialogueNpcId = entity.id;
    this.dialogueCameraElapsed = 0;
    const view = this.npcDialogueEngine.startConversation(
      entity,
      npc.greeting,
      profile?.followUp ?? 'Quiet stretch of the district today. Let me know if you need bearings.',
      this.settings.gameTimeMinutes
    );
    this.dialogueSpeechStartedAtSec = this.elapsedSec;
    this.dialogueSpeechText = view.text;
    this.dialogueSpeechUntilSec = this.elapsedSec + THREE.MathUtils.clamp(view.text.length / 13, 1.6, 5.2);
    this.startDialogueSpeech(view.text);
    this.callbacks.onTalkNpc({
      npcId: npc.id,
      name: npc.name,
      role: npc.role,
      greeting: view.text,
      profileId: npc.profileId,
    });
    this.callbacks.onDialogueUpdate?.(view);
    this.npcEventBus.emit({
      type: 'player_interaction',
      priority: 8,
      chunkId: this.activeChunk.chunkId,
      x: npc.x,
      z: npc.z,
      radiusMeters: 16,
      gameTimeMinutes: this.settings.gameTimeMinutes,
    });
  }

  public selectDialogueChoice(choiceId: string): DialogueChoiceExecutionResult | null {
    if (!this.activeDialogueNpcId) return null;
    const entity = this.npcSim.getEntity(this.activeDialogueNpcId);
    if (!entity) return null;
    const result = this.npcDialogueEngine.selectChoice(entity, choiceId, this.settings.gameTimeMinutes);
    if (!result) return null;

    this.audio.playUiTick();
    this.playerGestureUntilSec = this.elapsedSec + 1.05;
    const responseText = result.view?.text ?? result.outcome.responseText ?? '';
    this.dialogueSpeechStartedAtSec = this.elapsedSec;
    this.dialogueSpeechText = responseText;
    this.dialogueSpeechUntilSec = this.elapsedSec + THREE.MathUtils.clamp(responseText.length / 13, 1.4, 4.8);
    this.startDialogueSpeech(responseText);
    this.callbacks.onDialogueOutcome?.(result, entity.id, entity.profileId);

    if (result.ended) {
      this.callbacks.onDialogueUpdate?.(result.view);
      if (!result.view) {
        this.endDialogue();
      } else {
        // Closing line displayed — release NPC movement so they smoothly return to routine
        this.npcSim.endPlayerInteraction(entity.id);
        this.activeDialogueNpcId = null;
      }
    } else {
      this.callbacks.onDialogueUpdate?.(result.view);
    }
    return result;
  }

  public endDialogue(): void {
    if (this.activeDialogueNpcId) {
      this.npcSim.endPlayerInteraction(this.activeDialogueNpcId);
      this.activeDialogueNpcId = null;
    }
    this.audio.stopDialogueSpeech();
    this.dialogueSpeechAudioActive = false;
    this.dialogueSpeechNpcId = null;
    this.dialogueSpeechBoundaryCount = 0;
    this.dialogueSpeechUntilSec = 0;
    this.dialogueSpeechStartedAtSec = 0;
    this.dialogueSpeechText = '';
    this.dialogueCameraElapsed = 0;
    this.playerGestureUntilSec = 0;
    this.npcDialogueEngine.endConversation();
    this.callbacks.onDialogueUpdate?.(null);
  }

  public exportNpcSimulationRecords(): Record<string, NpcPersistedRecord> {
    return this.npcSim.exportImportantNpcRecords(this.npcMemoryStore);
  }

  public importNpcSimulationRecords(
    records: Record<string, NpcPersistedRecord> | undefined,
    legacyMemory?: Record<string, { encounters: number; trustScore: number; notes: string[] }>
  ): void {
    if (records && Object.keys(records).length > 0) {
      this.npcSim.importImportantNpcRecords(records, this.npcMemoryStore);
    } else if (legacyMemory) {
      this.npcMemoryStore.importLegacyNpcMemoryMap(legacyMemory);
    }
  }

  public getNpcDebugSnapshot() {
    return {
      destinationCount: this.npcDestinationRegistry.size,
      totalEntities: this.npcSim.getActiveEntities().length,
      entities: this.npcSim.getActiveEntities().map((e) => ({
        id: e.id,
        name: e.name,
        role: e.role,
        lifecycle: e.lifecycle,
        behaviour: e.behaviour,
        animation: e.animation,
        lod: e.lod,
        activityLabel: e.activityLabel,
        x: Number(e.x.toFixed(2)),
        z: Number(e.z.toFixed(2)),
        destinationId: e.destinationId,
      })),
    };
  }

  public applyGraphicsPreset(preset: GraphicsPreset): void {
    const resolved = resolveEffectiveGraphics(
      { ...this.settings, graphicsPreset: preset },
      {
        isSoftwareGl: this.isSoftwareGl,
        maxTextureSize: this.capabilities.maxTextureSize,
        devicePixelRatio: window.devicePixelRatio || 1,
        viewportWidth: this.container.clientWidth || 1280,
        viewportHeight: this.container.clientHeight || 720,
        observedFps: this.lastFps || undefined,
      },
      this.capabilities.maxAnisotropy || 1
    );
    this.applyGraphicsSettings({
      ...this.settings,
      graphicsPreset: preset,
      shadowQuality: resolved.shadowQuality,
      textureQuality: resolved.textureQuality,
      renderScale: resolved.renderScale,
      viewDistance: resolved.viewDistance,
      environmentDetail: resolved.environmentDetail,
      lightingQuality: resolved.lightingQuality,
    });
  }

  public applyGraphicsSettings(settings: GameSettings): void {
    const resolved = resolveEffectiveGraphics(
      settings,
      {
        isSoftwareGl: this.isSoftwareGl,
        maxTextureSize: this.capabilities.maxTextureSize,
        devicePixelRatio: window.devicePixelRatio || 1,
        viewportWidth: this.container.clientWidth || 1280,
        viewportHeight: this.container.clientHeight || 720,
        observedFps: this.lastFps || undefined,
      },
      this.capabilities.maxAnisotropy || 1
    );

    this.currentEffectiveGraphicsPreset = resolved.effectivePreset;
    this.materials.setAnisotropy(resolved.anisotropyTarget);
    this.renderer.toneMappingExposure = resolved.exposure;
    this.postProcessing?.setQuality(resolved.effectivePreset);
    this.reflectionsEnabled =
      !this.isSoftwareGl && (resolved.effectivePreset === 'HIGH' || resolved.effectivePreset === 'ULTRA');
    this.rimLight.visible = resolved.lightingQuality !== 'low';

    // Apply environment detail visibility to architectural trim & street furniture
    const showDetails = resolved.environmentDetail !== 'low';
    for (const obj of this.detailObjects) {
      if (obj.userData.photorealisticLodLinked) continue;
      obj.visible = showDetails;
    }
    this.updatePhotorealisticBuildingLod();

    this.camera.far = Math.max(240, Math.min(900, resolved.viewDistance));
    this.camera.updateProjectionMatrix();
    this.streamManager.setBudget(getPlatformStreamingBudget('browser', resolved.viewDistance));

    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(Math.min(1, resolved.renderScale));
      this.postProcessing?.setPixelRatio(this.renderer.getPixelRatio());
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.max(0.5, Math.min(dpr, resolved.pixelRatioCap) * resolved.renderScale));
    this.postProcessing?.setPixelRatio(this.renderer.getPixelRatio());

    const shadowEnabled = resolved.shadowQuality !== 'off';
    const mapSize = resolved.shadowMapSize;
    this.renderer.shadowMap.enabled = shadowEnabled;
    this.sunLight.castShadow = shadowEnabled;
    if (shadowEnabled && this.sunLight.shadow.mapSize.x !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  private updateAtmosphere(minutes: number, weather: WeatherMode): void {
    if (this.activeInterior) return;
    const atmo = computeAtmosphereState(minutes, weather);
    if (this.irradianceVolume) {
      // The district's SH coefficients remain baked for its loaded geometry,
      // while the live probe contribution follows the day/night and weather cycle.
      this.irradianceVolume.grid.intensity = THREE.MathUtils.clamp(
        0.34 + atmo.dayFactor * 0.24 + atmo.wetness * 0.05 - atmo.cloudDarkness * 0.06,
        0.28,
        0.66
      );
    }

    this._bgColor.setHex(atmo.fogHex);
    this._sunColor.setHex(atmo.sunHex);
    this._hemiSky.setHex(atmo.hemiSkyHex);
    this._hemiGround.setHex(atmo.hemiGroundHex);

    this.scene.background = this._bgColor;
    this.fog.color.copy(this._bgColor);
    this.fog.density = atmo.fogDensity;

    this.sunLight.color.copy(this._sunColor);
    this.sunLight.intensity = atmo.sunIntensity;
    this.sunLight.position.set(
      atmo.sunAzimuth * 120,
      Math.max(30, atmo.sunElevation * 120),
      38
    );
    const volumetricDensity =
      weather === 'fog' ? 0.0075 :
      weather === 'mist' ? 0.0038 :
      weather === 'rain' ? 0.0014 :
      weather === 'overcast' ? 0.00065 :
      weather === 'cloudy' ? 0.00038 : 0.00012;
    const streetSmokeDensity =
      this.settings.weatherEffectsEnabled && (weather === 'fog' || weather === 'mist' || weather === 'rain') ? 0.022 : 0.012;
    this.postProcessing?.setAtmosphere(atmo.fogHex, volumetricDensity, streetSmokeDensity);
    this.postProcessing?.setSunDirection(this.sunLight.position.clone().normalize());

    this.hemiLight.color.copy(this._hemiSky);
    this.hemiLight.groundColor.copy(this._hemiGround);
    this.hemiLight.intensity = atmo.hemiIntensity;

    this.rimLight.color.setHex(atmo.rimHex);
    this.rimLight.intensity = atmo.rimIntensity;
    this.scene.environmentIntensity =
      (0.06 + atmo.dayFactor * 0.26) * (1 - atmo.cloudDarkness * 0.28) * (1 + atmo.wetness * 0.7);
    this.renderer.toneMappingExposure = atmo.exposure;

    this.currentWetness = atmo.wetness;
    updateStreetPuddles(this.exteriorGroup, this.currentWetness);
    this.currentLampLightIntensity =
      this.settings.lightingQuality === 'low' ? atmo.lampLightIntensity * 0.45 : atmo.lampLightIntensity;

    this.materials.applyAtmosphereState({
      wetness: atmo.wetness,
      windowEmissiveIntensity: atmo.windowEmissiveIntensity,
      lampEmissiveIntensity: atmo.lampEmissiveIntensity,
    });

    for (const light of this.streetLampLights) {
      light.intensity = this.currentLampLightIntensity;
    }

    this.skyDome.mesh.visible = true;
    this.skyDome.update(atmo, this.elapsedSec, this.camera.position);

    const precipEnabled = this.settings.weatherEffectsEnabled && atmo.precipKind !== 'none';
    if (this.rainLines) {
      this.rainLines.visible = precipEnabled && atmo.precipKind === 'rain';
    }
    if (this.weatherPoints) {
      this.weatherPoints.visible = precipEnabled && atmo.precipKind === 'mist';
    }
    this.lastRainMode = precipEnabled ? atmo.precipKind : 'none';
  }

  public getSnapshotState(): EngineSnapshotState {
    let x = this.player.x;
    let z = this.player.z;
    if (
      !this.activeInterior &&
      (Math.abs(this.activeChunk.origin.lat - this.worldOrigin.lat) > 1e-7 ||
        Math.abs(this.activeChunk.origin.lon - this.worldOrigin.lon) > 1e-7)
    ) {
      const ll = localToLatLon(x, z, this.worldOrigin.lat, this.worldOrigin.lon);
      const localInActive = latLonToLocal(
        ll.lat,
        ll.lon,
        this.activeChunk.origin.lat,
        this.activeChunk.origin.lon
      );
      x = localInActive.x;
      z = localInActive.z;
    }
    return {
      chunkId: this.activeChunk.chunkId,
      x,
      y: this.player.y,
      z,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      cameraMode: this.settings.cameraMode,
      interiorBuildingId: this.activeInterior?.building.id ?? null,
      gameTimeMinutes: this.settings.gameTimeMinutes,
      weather: this.settings.weather,
    };
  }

  public restoreSnapshotState(state: EngineSnapshotState): void {
    const safePos =
      Number.isFinite(state.x) &&
      Number.isFinite(state.z) &&
      !findCollidingBuildingIndexed(state.x, state.z, 0.5, this.buildingGrid)
        ? { x: state.x, y: Number.isFinite(state.y) ? Math.max(0, state.y) : 0, z: state.z }
        : { ...resolveOpenSpawnPoint(this.activeChunk), y: 0 };

    this.player.x = safePos.x;
    this.player.y = safePos.y;
    this.player.z = safePos.z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.grounded = safePos.y <= 0.01;
    this.player.yaw = Number.isFinite(state.yaw) ? state.yaw : 0;
    this.player.pitch = Number.isFinite(state.pitch) ? THREE.MathUtils.clamp(state.pitch, -0.55, 0.72) : 0.12;
    this.settings = {
      ...this.settings,
      cameraMode: state.cameraMode,
      gameTimeMinutes: state.gameTimeMinutes,
      weather: state.weather,
    };
    this.playerRig.root.position.set(this.player.x, this.player.y, this.player.z);
    this.playerRig.root.rotation.y = this.player.yaw;
    this.playerRig.root.visible = state.cameraMode === 'third-person';
    if (state.interiorBuildingId) {
      const b = this.allStreamedBuildings.find((item) => item.id === state.interiorBuildingId);
      if (b) this.enterBuilding(b);
    } else {
      this.exitBuildingImmediate();
      this.updateAtmosphere(state.gameTimeMinutes, state.weather);
    }
    this.camPos.set(
      this.player.x + Math.sin(this.player.yaw) * 3.9,
      this.player.y + 2.05 + Math.sin(this.player.pitch) * 0.9,
      this.player.z + Math.cos(this.player.yaw) * 3.9
    );
    this.camLook.set(
      this.player.x - Math.sin(this.player.yaw) * 0.85,
      this.player.y + 1.32,
      this.player.z - Math.cos(this.player.yaw) * 0.85
    );
    this.emitHudSnapshot();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize, { passive: true });
    window.addEventListener('pointermove', this.handleTitlePointerMove, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleTitlePointerMove = (event: PointerEvent): void => {
    if (this.mode !== 'title') return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.titlePointer.set(
      THREE.MathUtils.clamp(((event.clientX - rect.left) / width) * 2 - 1, -1, 1),
      THREE.MathUtils.clamp(1 - ((event.clientY - rect.top) / height) * 2, -1, 1)
    );
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setViewport(0, 0, w, h);
    this.postProcessing?.setSize(w, h);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.capabilities.contextLost = true;
    this.callbacks.onRendererError?.('WebGL rendering context lost. Waiting for GPU recovery…');
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.capabilities.contextLost = false;
    this.callbacks.onRendererError?.(null);
    this.applyGraphicsSettings(this.settings);
    this.updateAtmosphere(this.settings.gameTimeMinutes, this.settings.weather);
  };

  private getNpcScheduleBlocks(profileId: string, chunkId: string): NpcScheduleBlock[] {
    return [
      { startMinute: 0, endMinute: 420, activity: 'resting', chunkId, interiorPreferred: true, label: 'Off Duty' },
      { startMinute: 420, endMinute: 540, activity: 'commuting', chunkId, interiorPreferred: false, label: 'Morning Commute' },
      { startMinute: 540, endMinute: 1080, activity: 'working', chunkId, interiorPreferred: false, label: 'On Assignment' },
      { startMinute: 1080, endMinute: 1290, activity: 'socializing', chunkId, interiorPreferred: false, label: 'Evening Patrol' },
      { startMinute: 1290, endMinute: 1440, activity: 'patrolling', chunkId, interiorPreferred: false, label: 'Night Watch' },
    ];
  }

  private recoverInvalidPlayerPosition(): void {
    if (!Number.isFinite(this.player.x) || !Number.isFinite(this.player.z) || !Number.isFinite(this.player.y)) {
      const safe = resolveOpenSpawnPoint(this.activeChunk);
      this.player.x = safe.x;
      this.player.y = 0;
      this.player.z = safe.z;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.vz = 0;
      this.player.grounded = true;
    }
  }

  private updateSimulation(dt: number): void {
    this.elapsedSec += dt;
    this.buildingLodAccum += dt;
    if (this.buildingLodAccum >= 0.35) {
      this.buildingLodAccum = 0;
      this.updatePhotorealisticBuildingLod();
    }

    // Animate water and refresh a local PMREM reflection probe at a low cadence.
    // The six-face capture runs only on HIGH/ULTRA and genuinely wet exteriors.
    if (!this.activeInterior) {
      this.materials.updateWater(this.elapsedSec);
      this.londonEnvironment?.update(dt);
      const atmo = computeAtmosphereState(this.settings.gameTimeMinutes, this.settings.weather);
      this.skyDome.update(atmo, this.elapsedSec, this.camera.position);
      if (this.reflectionProbe && this.reflectionsEnabled && atmo.wetness >= 0.55) {
        this.reflectionProbeAccum += dt;
        if (this.reflectionProbeAccum >= this.reflectionProbeIntervalSec) {
          this.reflectionProbeAccum = 0;
          this._vA.set(this.player.x, 1.15, this.player.z);
          try {
            this.reflectionProbe.update(this._vA, this.playerRig.root);
          } catch {
            // Keep the static RoomEnvironment map if a GPU cannot refresh the probe.
            this.reflectionsEnabled = false;
          }
        }
      } else {
        this.reflectionProbeAccum = 0;
      }
    }

    // Advance in-game clock gently when playing
    if (this.mode === 'playing' && !this.settings.timePaused) {
      const nextTime = advanceGameTimeMinutes(this.settings.gameTimeMinutes, dt);
      if (Math.floor(nextTime) !== Math.floor(this.settings.gameTimeMinutes)) {
        this.callbacks.onTimeSync(nextTime);
      }
      this.settings.gameTimeMinutes = nextTime;
      if (!this.activeInterior) {
        // Atmosphere application traverses streamed puddles and updates shared
        // materials/lights. The game clock advances slowly, so 4 Hz is visually
        // smooth and avoids doing scene-wide work on every render frame.
        this.atmosphereUpdateAccum += dt;
        if (this.atmosphereUpdateAccum >= 0.25) {
          this.atmosphereUpdateAccum %= 0.25;
          this.updateAtmosphere(nextTime, this.settings.weather);
        }
      }
    }

    // Particle buffers do not need to be rewritten at the full render rate.
    // 60 Hz keeps rain/mist fluid while leaving CPU time for 90 Hz rendering.
    this.weatherUpdateAccum += dt;
    if (this.weatherUpdateAccum >= 1 / 60) {
      const weatherDt = Math.min(0.1, this.weatherUpdateAccum);
      this.weatherUpdateAccum %= 1 / 60;
      if (this.rainLines && this.rainLines.visible && this.rainVelocities) {
        const attr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < this.rainVelocities.length; i++) {
          const o = i * 2;
          const dy = this.rainVelocities[i] * weatherDt;
          const streakLen = attr.getY(o) - attr.getY(o + 1);
          let yTop = attr.getY(o) - dy;
          let xTop = attr.getX(o) - dy * 0.12;
          if (yTop < 0) {
            yTop = 26;
            xTop = (Math.random() - 0.5) * 76;
          }
          attr.setXY(o, xTop, yTop);
          attr.setXY(o + 1, xTop - 0.14, yTop - streakLen);
        }
        attr.needsUpdate = true;
        this.rainLines.position.set(this.player.x, 0, this.player.z);
      }
      if (this.weatherPoints && this.weatherPoints.visible) {
        const attr = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          let py = attr.getY(i) - 1.1 * weatherDt;
          if (py < 0) py = 12;
          attr.setY(i, py);
        }
        attr.needsUpdate = true;
        this.weatherPoints.position.set(this.player.x, 0, this.player.z);
      }
    }

    if (this.activeInterior) updateInteriorElevators(this.interiorGroup, dt);

    // Steam vents become visible in damp/cold conditions; each streamed street
    // batch owns its own bounded particle pool and naturally pauses when unloaded.
    const hourForSteam = ((this.settings.gameTimeMinutes % 1440) + 1440) % 1440;
    const coldStreetAtmosphere =
      this.settings.weather === 'rain' ||
      this.settings.weather === 'fog' ||
      this.settings.weather === 'mist' ||
      hourForSteam < 360 ||
      hourForSteam >= 1260;
    const steamIntensity =
      !this.activeInterior && this.settings.weatherEffectsEnabled && coldStreetAtmosphere ? 0.9 : 0;
    this.streetSignalAccum += dt;
    const updateSignals = this.streetSignalAccum >= 0.1;
    if (updateSignals) this.streetSignalAccum = 0;
    this.steamUpdateAccum += dt;
    const updateSteam = this.steamUpdateAccum >= 1 / 30;
    const steamDt = updateSteam ? Math.min(0.1, this.steamUpdateAccum) : 0;
    if (updateSteam) this.steamUpdateAccum = 0;
    for (const batch of this.streetVisualBatches) {
      if (!batch.chunkGroup.parent) {
        if (batch.steam) batch.steam.points.visible = false;
        continue;
      }
      // Signal meshes are nested deeply; 10 Hz is visually sufficient and
      // avoids traversing every street object on every rendered frame.
      if (updateSignals) updateStreetTrafficSignals(batch.streetGroup, this.elapsedSec);
      if (batch.steam && updateSteam) updateStreetSteam(batch.steam, steamDt, steamIntensity);
    }

    this.smokeSourceAccum += dt;
    if (this.smokeSourceAccum >= 0.55) {
      this.smokeSourceAccum = 0;
      const smokeSources: THREE.Vector3[] = [];
      for (const batch of this.streetVisualBatches) {
        if (!batch.steam || !batch.chunkGroup.parent) continue;
        for (const emitter of batch.steam.emitterPositions) {
          const worldEmitter = emitter.clone();
          // StreetSteamSystem emitter positions are local to streetGroup, where
          // its particle Points object is attached; convert from that exact space.
          batch.streetGroup.localToWorld(worldEmitter);
          smokeSources.push(worldEmitter);
          if (smokeSources.length >= 16) break;
        }
        if (smokeSources.length >= 16) break;
      }
      this.postProcessing?.setSmokeSources(smokeSources);
    }

    // Living-city NPC AI simulation + 3-tier LOD + smooth animation blending
    if (!this.activeInterior) {
      this.npcSimulationAccum += dt;
      if (this.npcSimulationAccum >= 1 / 30) {
        const npcStepDt = Math.min(0.1, this.npcSimulationAccum);
        this.npcSimulationAccum = 0;
        this.npcSim.step({
        dt: npcStepDt,
        gameTimeMinutes: this.settings.gameTimeMinutes,
        weather: this.settings.weather,
        playerX: this.player.x,
        playerZ: this.player.z,
        roadGraph: this.roadGraph,
        buildingGrid: this.buildingGrid,
        pedestrianObstacleGrid: this.pedestrianObstacleGrid,
        dynamicObstacles: this.vehicleRegistry.getAllVehicles()
          .filter((vehicle) => vehicle.lifecycle === 'ACTIVE')
          .map((vehicle) => ({
            id: vehicle.id,
            x: vehicle.x,
            z: vehicle.z,
            radius: Math.hypot(vehicle.physics.halfWidthMeters, vehicle.physics.halfLengthMeters) + 0.2,
          })),
        destinationRegistry: this.npcDestinationRegistry,
        eventBus: this.npcEventBus,
        memoryStore: this.npcMemoryStore,
        maxPathfindsPerTick: 2,
        });
      }

      this.npcPopCheckAccum += dt;
      if (this.npcPopCheckAccum >= 3.0) {
        this.npcPopCheckAccum = 0;
        this.syncAmbientPopulationVisibility();
      }
    }

    const npcs = this.activeInterior ? this.interiorNpcs : this.exteriorNpcs;
    for (const npc of npcs) {
      if (!this.activeInterior) {
        const entity = this.npcSim.getEntity(npc.id);
        if (entity) {
          npc.x = entity.x;
          npc.z = entity.z;
          npc.yaw = entity.yaw;
          npc.speed = entity.speed;
          npc.lod = entity.lod;
          npc.walkPhase = entity.walkPhase;
          npc.pose = entity.animation === 'sit' ? 'sit' : entity.animation === 'walk' || entity.animation === 'run' ? 'walk' : 'stand';

          const populationVisible = npc.populationVisible !== false;
          const useFarVisual = populationVisible && entity.lod === 'FAR' && Boolean(npc.visualRoot);
          npc.rig.root.visible = populationVisible && !useFarVisual;
          if (npc.visualRoot) {
            npc.visualRoot.visible = useFarVisual;
            npc.visualRoot.position.set(npc.x, 0, npc.z);
            npc.visualRoot.rotation.y = npc.yaw + Math.PI;
          }
          if (!populationVisible) continue;
          if (useFarVisual) {
            const importedState =
              entity.animation === 'run' ? 'run' :
              entity.animation === 'walk' ? 'walk' :
              entity.animation === 'sit' ? 'sit' :
              entity.animation === 'greet' ? 'greet' :
              entity.animation === 'converse' ? 'talk' : 'idle';
            npc.animationUpdateAccum = (npc.animationUpdateAccum ?? 0) + dt;
            if (npc.animationUpdateAccum >= 1 / 20) {
              const animationDt = Math.min(0.1, npc.animationUpdateAccum);
              npc.animationUpdateAccum = 0;
              this.updateFarCharacterAnimation(npc.id, importedState, animationDt);
            }
            continue;
          }

          npc.rig.root.position.set(
            npc.x,
            entity.animation === 'sit' ? -0.35 : 0,
            npc.z
          );
          npc.rig.root.rotation.y = npc.yaw;

          npc.animationUpdateAccum = (npc.animationUpdateAccum ?? 0) + dt;
          const animationInterval = entity.lod === 'NEAR' ? 1 / 45 : 1 / 30;
          if (npc.animationUpdateAccum < animationInterval) continue;
          const animationDt = Math.min(0.1, npc.animationUpdateAccum);
          npc.animationUpdateAccum = 0;
          const animationState: HumanAnimationState =
            entity.animation === 'run' ? 'run' :
            entity.animation === 'walk' || entity.animation === 'turn' ? 'walk' :
            entity.animation === 'sit' ? 'sit' :
            entity.animation === 'greet' ? 'greet' :
            entity.animation === 'converse' ? 'converse' : 'idle';
          const partner = entity.conversationPartnerId
            ? this.npcSim.getEntity(entity.conversationPartnerId)
            : null;
          const gazeTargetX = this.activeDialogueNpcId === npc.id || !partner ? this.player.x : partner.x;
          const gazeTargetZ = this.activeDialogueNpcId === npc.id || !partner ? this.player.z : partner.z;
          const targetYaw = Math.atan2(-(gazeTargetX - npc.x), -(gazeTargetZ - npc.z));
          const gazeYaw = THREE.MathUtils.euclideanModulo(targetYaw - npc.yaw + Math.PI, Math.PI * 2) - Math.PI;
          const isSpeaking =
            (this.dialogueSpeechNpcId === npc.id && (this.dialogueSpeechAudioActive || this.elapsedSec < this.dialogueSpeechUntilSec)) ||
            (entity.animation === 'converse' && Math.sin(this.elapsedSec * 4 + npc.walkPhase) > 0.15);
          updateHumanRigAnimation(npc.rig, {
            state: entity.lod === 'FAR' ? 'idle' : animationState,
            playbackRate: animationState === 'run'
              ? THREE.MathUtils.clamp(entity.speed / 4.2, 0.82, 1.3)
              : animationState === 'walk'
                ? THREE.MathUtils.clamp(entity.speed / 1.45, 0.82, 1.3)
                : 1,
            time: this.elapsedSec + npc.rig.blinkOffset,
            deltaSeconds: animationDt,
            talkIntensity: isSpeaking ? 0.55 : 0,
            viseme: this.dialogueSpeechNpcId === npc.id ? this.getDialogueViseme() : 'rest',
            gazeYaw,
            gazePitch: 0.015,
            expression: isSpeaking || entity.animation === 'greet' || entity.animation === 'converse'
              ? 'friendly'
              : 'neutral',
          });
          continue;
        }
      }

      // Interior fallback breathing / pose is also updated at 30 Hz.
      npc.animationUpdateAccum = (npc.animationUpdateAccum ?? 0) + dt;
      if (npc.animationUpdateAccum < 1 / 30) continue;
      const animationDt = Math.min(0.1, npc.animationUpdateAccum);
      npc.animationUpdateAccum = 0;
      const block = npc.profileId
        ? resolveScheduleBlock(this.getNpcScheduleBlocks(npc.profileId, this.activeChunk.chunkId), this.settings.gameTimeMinutes)
        : null;
      const idleRate = block?.activity === 'resting' ? 0.9 : block?.activity === 'patrolling' ? 2.1 : 1.4;
      npc.walkPhase += dt * idleRate;
      const isSpeaking = this.dialogueSpeechNpcId === npc.id && (this.dialogueSpeechAudioActive || this.elapsedSec < this.dialogueSpeechUntilSec);
      updateHumanRigAnimation(npc.rig, {
        state: npc.pose === 'sit' ? 'sit' : 'idle',
        time: this.elapsedSec + npc.rig.blinkOffset,
        deltaSeconds: animationDt,
        talkIntensity: isSpeaking ? 0.55 : 0,
        viseme: this.dialogueSpeechNpcId === npc.id ? this.getDialogueViseme() : 'rest',
        gazeYaw: this.activeDialogueNpcId === npc.id ? -npc.yaw : 0,
        expression: isSpeaking ? 'friendly' : 'neutral',
      });
    }

    if (this.mode === 'title') {
      // An editorial three-quarter composition keeps the 3D spy and grand
      // tourer on the right while the HTML menu owns the left negative space.
      // Pointer movement adds a restrained camera parallax; page scroll drives
      // the same car's exploded-view animation through setTitleMenuProgress().
      this.titleHeroScene.update(
        this.elapsedSec,
        dt,
        this.titleMenuProgress,
        this.titlePointer.x,
        this.titlePointer.y
      );
      const narrow = this.container.clientWidth < 760;
      const cameraX = narrow ? 7.0 : 7.65;
      this.camera.position.set(
        this.player.x + cameraX + this.titlePointer.x * 0.42,
        (narrow ? 5.85 : 6.15) - this.titlePointer.y * 0.2,
        this.player.z + (narrow ? 16.2 : 14.6)
      );
      this.camera.lookAt(
        this.player.x + (narrow ? 6.35 : 6.55) + this.titlePointer.x * 0.2,
        1.15 - this.titlePointer.y * 0.07,
        this.player.z - 1.15
      );
      return;
    }

    if (this.mode !== 'playing') return;

    this.recoverInvalidPlayerPosition();

    // Poll unified input frame (keyboard + mouse + touch + gamepad)
    const frame = this.input.pollFrame(dt);
    this.player.yaw -= frame.lookDeltaX;
    this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - frame.lookDeltaY, -0.55, 0.72);
    const inputForward = this.vehicleDoorInteraction ? 0 : frame.moveForward;
    const inputRight = this.vehicleDoorInteraction ? 0 : frame.moveRight;

    // Update ambient road traffic (always alive outdoors on streets)
    this.indicatorBlinkAccum = (this.indicatorBlinkAccum + dt) % 0.85;
    const blinkOn = this.indicatorBlinkAccum < 0.42;
    const bound = this.loadedChunkIds.size > 1 ? 660 : 280;
    const activeVehicle = this.vehicleRegistry.getActivePlayerVehicle();

    // Resolve the real OSM road beneath each nearby vehicle at a modest cadence,
    // so tyre grip, suspension rumble, surface sound and dust match the actual road.
    this.roadSurfaceRefreshAccum += dt;
    if (this.roadSurfaceRefreshAccum >= 0.42) {
      this.roadSurfaceRefreshAccum = 0;
      // Only resolve surfaces for nearby moving traffic. The static road index
      // limits each query to local segments; parked/far vehicles need no per-frame scan.
      const vehicles = this.vehicleRegistry.getAllVehicles();
      const nearbyRadiusSq = 92 * 92;
      for (const vehicle of vehicles) {
        if (vehicle.parked || vehicle.lifecycle !== 'ACTIVE') continue;
        const dx = vehicle.x - this.player.x;
        const dz = vehicle.z - this.player.z;
        if (dx * dx + dz * dz > nearbyRadiusSq) continue;
        const match = this.vehicleWorldIndex.findNearestRoadSurface(vehicle.x, vehicle.z, 12);
        if (match) vehicle.roadSurface = match.surface;
      }
    }

    if (!this.activeInterior) {
      this.trafficSimulationAccum += dt;
      if (this.trafficSimulationAccum >= 1 / 30) {
        const trafficStepDt = Math.min(0.1, this.trafficSimulationAccum);
        this.trafficSimulationAccum = 0;
        this.trafficController.stepTraffic({
        dt: trafficStepDt,
        gameTimeMinutes: this.settings.gameTimeMinutes,
        weather: this.settings.weather,
        playerX: this.player.x,
        playerZ: this.player.z,
        playerVehicleId: activeVehicle?.id ?? null,
        allVehicles: this.vehicleRegistry.getAllVehicles(),
        roadGraph: this.roadGraph,
        buildingGrid: this.buildingGrid,
        waterAreas: this.streamedSurfaceWaterAreas,
        roads: this.streamedSurfaceRoads,
        worldIndex: this.vehicleWorldIndex,
        });
      }
    }
    if (!this.activeInterior) {
      this.parkedTrafficRefreshAccum += dt;
      if (this.parkedTrafficRefreshAccum >= 5) {
        this.parkedTrafficRefreshAccum = 0;
        this.refreshParkedTraffic();
      }
    }

    // Vehicle driving mode
    if (activeVehicle && !this.activeInterior) {
      const throttle = Math.max(0, inputForward);
      const brake = Math.max(0, -inputForward);
      const stepRes = stepVehiclePhysics(
        activeVehicle,
        {
          throttle,
          brake,
          steer: inputRight,
          handbrake: frame.handbrakeHeld,
        },
        this.buildingGrid,
        this.vehicleRegistry.getAllVehicles(),
        bound,
        dt,
        this.streamedSurfaceWaterAreas,
        this.streamedSurfaceRoads,
        this.vehicleWorldIndex
      );
      this.player.x = activeVehicle.x;
      this.player.y = 0;
      this.player.z = activeVehicle.z;
      this.player.vx = -Math.sin(activeVehicle.yaw) * activeVehicle.speedMps;
      this.player.vz = -Math.cos(activeVehicle.yaw) * activeVehicle.speedMps;
      this.player.yaw = activeVehicle.yaw;
      this.audio.updateVehicleAudio(true, activeVehicle.speedMps, throttle, stepRes.brakingHard);
      this.audio.updateRoadSurfaceAudio(activeVehicle.roadSurface, activeVehicle.speedMps, this.settings.weather);
    } else {
      this.audio.updateVehicleAudio(false, 0, 0, false);
      this.audio.updateRoadSurfaceAudio('asphalt', 0, this.settings.weather);
      // On-foot character controller with smooth acceleration, gravity & jumping
      const isRunning = frame.sprint;
      // Realistic pedestrian velocity: a natural walk and a sustainable run,
      // not the old 15 km/h 'walking' speed that caused visible foot sliding.
      const moveSpeed = isRunning ? 4.4 : 1.55;

      this._fwd.set(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
      this._right.set(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw));

      const moveLen = Math.hypot(inputForward, inputRight);
      const targetVx = moveLen > 0.05 ? ((this._fwd.x * (inputForward / Math.max(1, moveLen)) + this._right.x * (inputRight / Math.max(1, moveLen))) * moveSpeed) : 0;
      const targetVz = moveLen > 0.05 ? ((this._fwd.z * (inputForward / Math.max(1, moveLen)) + this._right.z * (inputRight / Math.max(1, moveLen))) * moveSpeed) : 0;
      const accelK = 1 - Math.exp(-(moveLen > 0.05 ? 14 : 18) * dt);
      this.player.vx += (targetVx - this.player.vx) * accelK;
      this.player.vz += (targetVz - this.player.vz) * accelK;

      const speedHoriz = Math.hypot(this.player.vx, this.player.vz);
      const wasMoving = this.player.moving;
      this.player.moving = speedHoriz > 0.12;
      if (this.player.moving && !wasMoving) this.playerLocomotionTransitionUntilSec = this.elapsedSec + 0.58;
      if (this.player.moving) {
        const dx = this.player.vx * dt;
        const dz = this.player.vz * dt;

        if (this.activeInterior) {
          const hw = this.activeInterior.layout.width * 0.5 - 0.85;
          const hd = this.activeInterior.layout.depth * 0.5 - 0.85;
          const nx = THREE.MathUtils.clamp(this.player.x + dx, -hw, hw);
          const nz = THREE.MathUtils.clamp(this.player.z + dz, -hd, hd);
          const hitProp = this.activeInterior.layout.props.some(
            (p) =>
              p.collidable &&
              Math.abs(nx - p.x) < p.w * 0.5 + 0.45 &&
              Math.abs(nz - p.z) < p.d * 0.5 + 0.45
          );
          if (!hitProp) {
            this.player.x = nx;
            this.player.z = nz;
          } else {
            this.player.vx = 0;
            this.player.vz = 0;
          }
        } else {
          const candX = THREE.MathUtils.clamp(this.player.x + dx, -bound, bound);
          const candZ = THREE.MathUtils.clamp(this.player.z + dz, -bound, bound);
          if (!findCollidingBuildingIndexed(candX, this.player.z, 0.72, this.buildingGrid)) {
            this.player.x = candX;
          } else {
            this.player.vx = 0;
          }
          if (!findCollidingBuildingIndexed(this.player.x, candZ, 0.72, this.buildingGrid)) {
            this.player.z = candZ;
          } else {
            this.player.vz = 0;
          }
        }

        if (this.player.grounded) {
          const stepDist = Math.hypot(dx, dz);
          this.player.walkPhase += stepDist * 3.1;
          this.player.stepAccum += stepDist;
          if (this.player.stepAccum > (isRunning ? 2.1 : 1.7)) {
            this.player.stepAccum = 0;
            this.audio.playFootstep(Boolean(this.activeInterior));
          }
        }

        updateHumanRigAnimation(this.playerRig, {
          state: this.elapsedSec < this.playerLocomotionTransitionUntilSec ? 'transition' : isRunning ? 'run' : 'walk',
          playbackRate: 1,
          time: this.elapsedSec,
          deltaSeconds: dt,
          talkIntensity: 0,
          gazeYaw: this.getPlayerDialogueGazeYaw(),
        });
      } else {
        updateHumanRigAnimation(this.playerRig, {
          state: this.elapsedSec < this.playerGestureUntilSec ? 'greet' : 'idle',
          time: this.elapsedSec,
          deltaSeconds: dt,
          talkIntensity: 0,
          gazeYaw: this.getPlayerDialogueGazeYaw(),
          expression: this.elapsedSec < this.playerGestureUntilSec ? 'friendly' : 'neutral',
        });
      }

      // Gravity and ground height detection (y = 0 street/floor plane)
      if (!this.player.grounded || this.player.vy > 0) {
        this.player.vy -= 18.5 * dt;
        this.player.y += this.player.vy * dt;
        if (this.player.y <= 0) {
          this.player.y = 0;
          this.player.vy = 0;
          this.player.grounded = true;
        }
      }

      this.playerRig.root.position.set(this.player.x, this.player.y, this.player.z);
      this.playerRig.root.rotation.y = this.player.yaw;
    }

    // Keep the playable avatar anchored to the authoritative simulation point.
    // This final sync runs after movement/collision and after vehicle interactions.
    if (!this.vehicleRegistry.getActivePlayerVehicle()) {
      this.playerRig.root.position.set(this.player.x, this.player.y, this.player.z);
      this.playerRig.root.rotation.y = this.player.yaw;
      this.playerRig.root.visible = this.settings.cameraMode === 'third-person';
    }

    if (this.vehicleDoorInteraction) {
      this.updateVehicleDoorInteraction(dt);
    }

    // Distance-based visuals: near cars keep the articulated full-detail rig;
    // far traffic and parked cars use a model-specific batched proxy with ~5 draw calls.
    const vehiclesForVisuals = this.vehicleRegistry.getAllVehicles();
    for (const v of vehiclesForVisuals) {
      if (v.parked) {
        const distance = Math.hypot(v.x - this.player.x, v.z - this.player.z);
        v.lod = distance < 45 ? 'NEAR' : distance < 80 ? 'MID' : 'FAR';
      }

      const renderDistance = Math.hypot(v.x - this.player.x, v.z - this.player.z);
      if (renderDistance >= 34) {
        const rig = this.vehicleRigs.get(v.id);
        if (rig) rig.root.visible = false;
        const farVisual = this.ensureFarVehicleVisual(v);
        farVisual.visible = true;
        syncFarVehicleVisual(farVisual, v);
        continue;
      }

      const oldFarVisual = this.farVehicleVisuals.get(v.id);
      if (oldFarVisual) {
        this.vehicleLayerGroup.remove(oldFarVisual);
        disposeFarVehicleVisual(oldFarVisual);
        this.farVehicleVisuals.delete(v.id);
      }
      const rig = this.ensureVehicleRig(v);
      rig.root.visible = true;
      syncVehicleRigVisuals(rig, v, blinkOn);
    }
    this.vehicleEffectsAccum += dt;
    if (this.vehicleEffectsAccum >= 1 / 45) {
      const effectsDt = Math.min(0.1, this.vehicleEffectsAccum);
      this.vehicleEffectsAccum = 0;
      this.vehicleSurfaceEffects?.update(effectsDt, this.vehicleRegistry.getAllVehicles(), this.settings.weather, this.camera.position);
    }

    // Player-centered streaming evaluation (throttled ~4Hz for zero frame jitter)
    if (!this.activeInterior) {
      this.streamCheckAccum += dt;
      if (this.streamCheckAccum >= 0.25) {
        this.streamCheckAccum = 0;
        const ll = localToLatLon(this.player.x, this.player.z, this.worldOrigin.lat, this.worldOrigin.lon);
        this.streamManager.update(ll.lat, ll.lon, -this.player.vz, this.player.vx);
      }
    }

    // Nearby interaction search scans streamed world entities; 10 Hz is
    // responsive for prompts without repeating that search on every frame.
    this.interactionRefreshAccum += dt;
    if (this.interactionRefreshAccum >= 0.1) {
      this.interactionRefreshAccum %= 0.1;
      this.detectInteraction();
      const interactKey = this.currentInteraction ? `${this.currentInteraction.type}:${this.currentInteraction.id}` : '';
      if (interactKey !== this.lastEmittedInteractKey) {
        this.lastEmittedInteractKey = interactKey;
        this.emitHudSnapshot();
      }
    }

    // Update camera (Vehicle Chase / Far Chase / Hood OR On-Foot 1P / 3P) with obstruction pull-in
    const dampK = 1 - Math.exp(-12 * dt);
    if (activeVehicle && !this.activeInterior) {
      const vCamMode = this.vehicleRegistry.getVehicleCameraMode();
      if (vCamMode === 'hood') {
        const fwdX = -Math.sin(activeVehicle.yaw);
        const fwdZ = -Math.cos(activeVehicle.yaw);
        this._vA.set(activeVehicle.x + fwdX * 0.15, 1.42, activeVehicle.z + fwdZ * 0.15);
        this._vB.set(
          activeVehicle.x + fwdX * 14,
          1.25 + Math.sin(this.player.pitch) * 3,
          activeVehicle.z + fwdZ * 14
        );
        this.camera.position.copy(this._vA);
        this.camera.lookAt(this._vB);
      } else {
        const targetDist = vCamMode === 'far-chase' ? 11.4 : 7.6;
        const targetHeight = vCamMode === 'far-chase' ? 4.1 : 2.95;
        let safeDist = targetDist;
        const backX = Math.sin(activeVehicle.yaw);
        const backZ = Math.cos(activeVehicle.yaw);
        for (let step = 2.0; step <= targetDist; step += 0.85) {
          const sx = activeVehicle.x + backX * step;
          const sz = activeVehicle.z + backZ * step;
          if (findCollidingBuildingIndexed(sx, sz, 0.45, this.buildingGrid)) {
            safeDist = Math.max(2.6, step - 0.65);
            break;
          }
        }
        this._vA.set(
          activeVehicle.x + backX * safeDist,
          targetHeight + Math.sin(this.player.pitch) * 1.1,
          activeVehicle.z + backZ * safeDist
        );
        this._vB.set(
          activeVehicle.x - backX * 4.5,
          1.25,
          activeVehicle.z - backZ * 4.5
        );
        this.camPos.lerp(this._vA, 1 - Math.exp(-8.5 * dt));
        this.camLook.lerp(this._vB, 1 - Math.exp(-11 * dt));
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camLook);
      }
    } else if (this.settings.cameraMode === 'first-person') {
      this._vA.set(this.player.x, this.player.y + 1.66, this.player.z);
      this._vB.set(
        this.player.x - Math.sin(this.player.yaw) * Math.cos(this.player.pitch) * 8,
        this.player.y + 1.66 + Math.sin(this.player.pitch) * 8,
        this.player.z - Math.cos(this.player.yaw) * Math.cos(this.player.pitch) * 8
      );
      this.camera.position.copy(this._vA);
      this.camera.lookAt(this._vB);
    } else {
      const baseDist = this.activeInterior ? 3.1 : 3.9;
      const height = this.player.y + (this.activeInterior ? 2.1 : 2.05);
      let safeDist = baseDist;

      // Exterior obstruction check: pull camera forward before clipping inside building footprints
      if (!this.activeInterior) {
        const dirX = Math.sin(this.player.yaw);
        const dirZ = Math.cos(this.player.yaw);
        for (let step = 1.0; step <= baseDist; step += 0.65) {
          const sx = this.player.x + dirX * step;
          const sz = this.player.z + dirZ * step;
          if (findCollidingBuildingIndexed(sx, sz, 0.35, this.buildingGrid)) {
            safeDist = Math.max(1.5, step - 0.55);
            break;
          }
        }
      }

      const desiredX = this.player.x + Math.sin(this.player.yaw) * safeDist;
      const desiredZ = this.player.z + Math.cos(this.player.yaw) * safeDist;
      const desiredY = height + Math.sin(this.player.pitch) * 1.4;

      if (this.activeInterior) {
        const hw = this.activeInterior.layout.width * 0.5 - 0.6;
        const hd = this.activeInterior.layout.depth * 0.5 - 0.6;
        this._vA.set(
          THREE.MathUtils.clamp(desiredX, -hw, hw),
          Math.min(desiredY, this.activeInterior.layout.ceilingHeight - 0.4),
          THREE.MathUtils.clamp(desiredZ, -hd, hd)
        );
      } else {
        this._vA.set(desiredX, desiredY, desiredZ);
      }
      this._vB.set(
        this.player.x - Math.sin(this.player.yaw) * 0.85,
        this.player.y + 1.32 + Math.sin(this.player.pitch) * 0.9,
        this.player.z - Math.cos(this.player.yaw) * 0.85
      );
      this.camPos.lerp(this._vA, dampK);
      this.camLook.lerp(this._vB, dampK);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }

    if (this.activeDialogueNpcId) {
      this.updateDialogueCamera(dt);
    }
  }

  private getPlayerDialogueGazeYaw(): number {
    if (!this.activeDialogueNpcId) return 0;
    const npc = (this.activeInterior ? this.interiorNpcs : this.exteriorNpcs)
      .find((candidate) => candidate.id === this.activeDialogueNpcId);
    if (!npc) return 0;
    const desiredYaw = Math.atan2(-(npc.x - this.player.x), -(npc.z - this.player.z));
    return THREE.MathUtils.euclideanModulo(desiredYaw - this.player.yaw + Math.PI, Math.PI * 2) - Math.PI;
  }

  private updateDialogueCamera(dt: number): void {
    const npc = (this.activeInterior ? this.interiorNpcs : this.exteriorNpcs)
      .find((candidate) => candidate.id === this.activeDialogueNpcId);
    if (!npc) return;

    this.dialogueCameraElapsed += dt;
    const shotIndex = Math.floor(this.dialogueCameraElapsed / 5.4) % 3;
    let dx = npc.x - this.player.x;
    let dz = npc.z - this.player.z;
    let distance = Math.hypot(dx, dz);
    if (distance < 0.1) {
      dx = -Math.sin(this.player.yaw);
      dz = -Math.cos(this.player.yaw);
      distance = 1;
    }
    dx /= distance;
    dz /= distance;
    const sideX = -dz;
    const sideZ = dx;
    const midpointX = (this.player.x + npc.x) * 0.5;
    const midpointZ = (this.player.z + npc.z) * 0.5;

    if (shotIndex === 0) {
      // Establishing two-shot: both speakers remain visible in the frame.
      this._vA.set(midpointX + sideX * 3.7 - dx * 0.35, 2.15, midpointZ + sideZ * 3.7 - dz * 0.35);
      this._vB.set(midpointX, 1.35, midpointZ);
    } else if (shotIndex === 1) {
      // Player over-the-shoulder shot, focused on the speaking NPC.
      this._vA.set(this.player.x - dx * 1.75 + sideX * 0.62, 1.78, this.player.z - dz * 1.75 + sideZ * 0.62);
      this._vB.set(npc.x, 1.58, npc.z);
    } else {
      // Reverse close-up from the NPC side, with a gentle conversational angle.
      this._vA.set(npc.x + dx * 2.25 - sideX * 0.5, 1.72, npc.z + dz * 2.25 - sideZ * 0.5);
      this._vB.set(npc.x - dx * 0.18, 1.53, npc.z - dz * 0.18);
    }

    const cameraBlend = 1 - Math.exp(-3.6 * Math.max(0, dt));
    this.camPos.lerp(this._vA, cameraBlend);
    this.camLook.lerp(this._vB, cameraBlend);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private detectInteraction(): void {
    let found: InteractionPrompt | null = null;

    if (this.activeInterior) {
      const exit = this.activeInterior.layout.exitDoor;
      if (Math.hypot(this.player.x - exit.x, this.player.z - exit.z) < 3.4) {
        found = {
          id: 'exit-building',
          type: 'building-exit',
          label: `Exit ${this.activeInterior.layout.buildingName}`,
          detail: 'Return to street',
        };
      } else {
        const nearbyElevator = findNearestInteriorElevator(this.interiorGroup, this.player.x, this.player.z);
        if (nearbyElevator) {
          const open = Boolean(nearbyElevator.userData.elevatorOpen);
          found = {
            id: `elevator-${nearbyElevator.uuid}`,
            type: 'elevator',
            label: open ? 'Close elevator doors' : 'Open elevator doors',
            detail: 'Use the lift call panel · single-floor interior',
          };
        } else {
          const clueProp = findNearbyInvestigationClue(
            this.activeInterior.layout,
            this.player.x,
            this.player.z
          );
          if (clueProp?.investigationClueId) {
            found = {
              id: clueProp.id,
              type: 'prop',
              clueId: clueProp.investigationClueId,
              label: clueProp.investigationClueLabel ?? 'Inspect evidence',
              detail: 'Examine the object and record its clue',
            };
          } else {
            for (const npc of this.interiorNpcs) {
              if (Math.hypot(this.player.x - npc.x, this.player.z - npc.z) < 3.2) {
                found = {
                  id: npc.id,
                  type: 'npc',
                  npcId: npc.id,
                  label: `Speak with ${npc.name}`,
                  detail: npc.role,
                };
                break;
              }
            }
          }
        }
      }
    } else {
      const drivingNow = this.vehicleRegistry.getActivePlayerVehicle();
      if (drivingNow) {
        found = {
          id: drivingNow.id,
          type: 'vehicle',
          label: `Exit ${drivingNow.displayName}`,
          detail: Math.abs(drivingNow.speedMps) > 1.0 ? 'Slow down & step out safely' : 'Park & return to foot',
        };
      } else {
        let bestNpcDist = 3.4;
        let bestNpcPrompt: InteractionPrompt | null = null;
        for (const npc of this.exteriorNpcs) {
          if (!npc.rig.root.visible) continue;
          const d = Math.hypot(this.player.x - npc.x, this.player.z - npc.z);
          const maxDist = npc.profileId ? 3.5 : 2.8;
          if (d < maxDist && d < bestNpcDist) {
            bestNpcDist = d;
            const entity = this.npcSim.getEntity(npc.id);
            bestNpcPrompt = {
              id: npc.id,
              type: 'npc',
              npcId: npc.id,
              label: `Speak with ${npc.name}`,
              detail: entity ? `${npc.role} · ${entity.activityLabel}` : npc.role,
            };
          }
        }

        const nearVeh = this.vehicleRegistry.findNearestAccessibleVehicle(this.player.x, this.player.z, 4.5);
        const vehDist = nearVeh ? Math.hypot(this.player.x - nearVeh.x, this.player.z - nearVeh.z) : Infinity;

        if (nearVeh && (!bestNpcPrompt || vehDist <= bestNpcDist + 0.6)) {
          found = {
            id: nearVeh.id,
            type: 'vehicle',
            label: `Enter ${nearVeh.displayName}`,
            detail: 'WASD Drive · Space Brake · L Lights · V Cam',
          };
        } else if (bestNpcPrompt) {
          found = bestNpcPrompt;
        } else {
          const nearB = findNearestEnterableBuilding(this.player.x, this.player.z, this.allStreamedBuildings, 7.2);
          if (nearB && nearB.building.interiorTemplate) {
            const b = nearB.building;
            found = {
              id: b.id,
              type: 'building-enter',
              buildingId: b.id,
              templateId: b.interiorTemplate ?? undefined,
              label: `Enter ${b.name ?? `${b.category} building`}`,
              detail: `Procedural ${b.interiorTemplate} interior`,
            };
          }
        }
      }
    }
    this.currentInteraction = found;
  }

  private emitHudSnapshot(): void {
    const ll = localToLatLon(this.player.x, this.player.z, this.worldOrigin.lat, this.worldOrigin.lon);
    const npcs = this.activeInterior ? this.interiorNpcs : this.exteriorNpcs;
    const nearNpcCount = npcs.filter((n) => n.lod === 'NEAR').length;
    const heading = ((-this.player.yaw * 180) / Math.PI % 360 + 360) % 360;
    const vehicleHud = this.vehicleRegistry.buildHudSnapshot();

    this.callbacks.onHudUpdate({
      chunkId: this.activeChunk.chunkId,
      regionId: this.activeChunk.regionId,
      city: this.activeChunk.city,
      locationLabel: this.activeInterior ? this.activeInterior.layout.buildingName : this.activeChunk.displayName,
      insideBuildingName: this.activeInterior ? this.activeInterior.layout.buildingName : null,
      insideTemplate: this.activeInterior ? this.activeInterior.layout.templateId : null,
      inVehicle: vehicleHud.active,
      lat: ll.lat,
      lon: ll.lon,
      headingDeg: Math.round(heading),
      playerX: Number(this.player.x.toFixed(1)),
      playerZ: Number(this.player.z.toFixed(1)),
      cameraMode: this.settings.cameraMode,
      gameTimeMinutes: this.settings.gameTimeMinutes,
      weather: this.settings.weather,
      interaction: this.currentInteraction,
      nearNpcCount,
      totalNpcCount: npcs.length,
      loadedChunkCount: Math.max(1, this.loadedChunkIds.size),
      activeBuildingCount: this.allStreamedBuildings.length,
      vehicle: vehicleHud,
    });
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTimeMs) / 1000;
    this.lastTimeMs = now;
    const maxStepDt = this.isSoftwareGl ? 0.12 : 0.05;
    const dt = Math.min(Math.max(rawDt, 0.001), maxStepDt);

    this.updateSimulation(dt);

    // Opt-in diagnostics for avatar visibility and terrain height. This path
    // is completely inactive unless the preview URL includes ?debugPlayer=1.
    if (this.playerDebugEnabled) {
      this.playerDebugRefreshAccum += Math.max(0, rawDt);
      if (this.playerDebugRefreshAccum >= 0.5) {
        this.playerDebugRefreshAccum = 0;
        const rootWorld = this.playerRig.root.getWorldPosition(new THREE.Vector3());
        const bounds = new THREE.Box3().setFromObject(this.playerRig.root);
        const boundsSize = bounds.getSize(new THREE.Vector3());
        const terrainHits: Array<{ name: string; y: number; distance: number }> = [];
        if (!this.activeInterior) {
          const ray = new THREE.Raycaster(
            new THREE.Vector3(this.player.x, 500, this.player.z),
            new THREE.Vector3(0, -1, 0),
            0,
            500
          );
          for (const hit of ray.intersectObjects(this.exteriorGroup.children, true).slice(0, 6)) {
            terrainHits.push({
              name: hit.object.name || hit.object.type,
              y: Number(hit.point.y.toFixed(3)),
              distance: Number(hit.distance.toFixed(3)),
            });
          }
        }
        let meshCount = 0;
        let skinnedMeshCount = 0;
        this.playerRig.root.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh) meshCount++;
          if ((object as THREE.SkinnedMesh).isSkinnedMesh) skinnedMeshCount++;
        });
        (window as Window & { __ATLAS_PLAYER_DEBUG?: Record<string, unknown> }).__ATLAS_PLAYER_DEBUG = {
          mode: this.mode,
          cameraMode: this.settings.cameraMode,
          activeVehicleId: this.vehicleRegistry.getActivePlayerVehicle()?.id ?? null,
          player: {
            x: Number(this.player.x.toFixed(3)),
            y: Number(this.player.y.toFixed(3)),
            z: Number(this.player.z.toFixed(3)),
            yaw: Number(this.player.yaw.toFixed(3)),
          },
          root: {
            visible: this.playerRig.root.visible,
            parent: this.playerRig.root.parent?.type ?? null,
            childCount: this.playerRig.root.children.length,
            meshCount,
            skinnedMeshCount,
            x: Number(rootWorld.x.toFixed(3)),
            y: Number(rootWorld.y.toFixed(3)),
            z: Number(rootWorld.z.toFixed(3)),
            boundsEmpty: bounds.isEmpty(),
            boundsHeight: Number(boundsSize.y.toFixed(3)),
            boundsMinY: Number(bounds.min.y.toFixed(3)),
            boundsMaxY: Number(bounds.max.y.toFixed(3)),
          },
          camera: {
            x: Number(this.camera.position.x.toFixed(3)),
            y: Number(this.camera.position.y.toFixed(3)),
            z: Number(this.camera.position.z.toFixed(3)),
            distanceToPlayer: Number(this.camera.position.distanceTo(rootWorld).toFixed(3)),
          },
          terrainHits,
        };
      }
    }

    if (this.postProcessing) {
      const activeVehicleForBlur = this.vehicleRegistry.getActivePlayerVehicle();
      const motionSpeed = activeVehicleForBlur
        ? Math.abs(activeVehicleForBlur.speedMps)
        : Math.hypot(this.player.vx, this.player.vz);
      this.postProcessing.setMotionBlurIntensity(
        THREE.MathUtils.clamp((motionSpeed - 3.0) / 20.0, 0, 0.72)
      );
      this._vC.copy(this.sunLight.position).project(this.camera);
      const sunVisible =
        this._vC.z >= -1 &&
        this._vC.z <= 1 &&
        this._vC.x >= -1.15 &&
        this._vC.x <= 1.15 &&
        this._vC.y >= -1.15 &&
        this._vC.y <= 1.15;
      const shaftStrength = sunVisible
        ? Math.min(0.085, Math.max(0, this.sunLight.intensity * 0.038))
        : 0;
      this.postProcessing.setSunPosition(
        this._vC.x * 0.5 + 0.5,
        this._vC.y * 0.5 + 0.5,
        shaftStrength
      );
      this.postProcessing.setLensFocus(this.camera.position.distanceTo(this.camLook));
      this.postProcessing.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudAccum += dt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      this.emitHudSnapshot();
    }

    this.frameCounter++;
    this.fpsAccum += rawDt;
    this.telemetryAccum += rawDt;
    if (this.telemetryAccum >= 1.0) {
      this.lastFps = Math.round(this.frameCounter / Math.max(0.01, this.fpsAccum));
      this.callbacks.onTelemetry({
        fps: this.lastFps,
        frameTimeMs: Math.round((this.fpsAccum / Math.max(1, this.frameCounter)) * 1000),
        drawCalls: this.renderer.info.render.calls,
        visibleTriangles: this.renderer.info.render.triangles,
        loadedChunks: Math.max(1, this.loadedChunkIds.size),
        activeNpcs: (this.activeInterior ? this.interiorNpcs : this.exteriorNpcs).length,
      });
      // AUTO quality changes only at the telemetry boundary, never mid-frame.
      // The 80/100 FPS hysteresis prevents rapid quality oscillation around 90.
      if (this.settings.graphicsPreset === 'AUTO') {
        const nextProfile = resolveAutoGraphicsPreset({
          isSoftwareGl: this.capabilities.isSoftwareGl,
          maxTextureSize: this.capabilities.maxTextureSize,
          devicePixelRatio: window.devicePixelRatio || 1,
          viewportWidth: this.container.clientWidth || 1280,
          viewportHeight: this.container.clientHeight || 720,
          observedFps: this.lastFps,
          currentPreset: this.currentEffectiveGraphicsPreset,
        });
        if (nextProfile !== this.currentEffectiveGraphicsPreset) {
          this.applyGraphicsSettings(this.settings);
        }
      }
      this.frameCounter = 0;
      this.fpsAccum = 0;
      this.telemetryAccum = 0;
    }

    // Keep the render loop on the browser's display-synchronized scheduler.
    // The former software-GL fence polling inserted an unconditional 80 ms
    // delay after every frame, capping that path near 12 FPS even when frames
    // were ready sooner. Let the browser/GPU apply natural back-pressure.
    this.frameId = requestAnimationFrame(this.tick);
  };

  public dispose(): void {
    this.disposed = true;
    this.providerAbort?.abort();
    this.streamManager.cancelAll();
    this.roadGraph.clear();
    this.buildingGrid.clear();
    this.npcSim.dispose();
    this.npcEventBus.clear();
    this.npcDestinationRegistry.clear();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handleTitlePointerMove);
    this.titleHeroScene.dispose();
    this.scene.remove(this.titleHeroScene.root);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.input.dispose();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.clearCharacterAnimationRuntimes();
    disposeHumanRig(this.playerRig);
    this.londonEnvironment?.dispose();
    this.londonEnvironment = null;
    this.londonCollisionWaterAreas = [];
    this.disposeGroupChildren(this.exteriorGroup);
    this.clearAllVehicleRigs();
    this.vehicleRegistry.clear();
    this.disposeGroupChildren(this.interiorGroup);
    this.vehicleSurfaceEffects?.dispose();
    this.vehicleSurfaceEffects = null;
    if (this.rainLines) {
      this.rainLines.geometry.dispose();
      (this.rainLines.material as THREE.Material).dispose();
      this.rainLines = null;
    }
    if (this.weatherPoints) {
      this.weatherPoints.geometry.dispose();
      (this.weatherPoints.material as THREE.Material).dispose();
      this.weatherPoints = null;
    }
    this.skyDome.dispose();
    this.assetPipeline.dispose();
    this.reflectionProbe?.dispose(this.envRT?.texture ?? null);
    this.reflectionProbe = null;
    this.irradianceVolume?.dispose();
    this.irradianceVolume = null;
    this.postProcessing?.dispose();
    this.postProcessing = null;
    this.envRT?.dispose();
    this.envRT = null;
    this.materials.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
