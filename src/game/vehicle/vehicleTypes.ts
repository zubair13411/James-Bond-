/**
 * Canonical Vehicle, Physics, Traffic, Customization, Persistence & Transport Contracts.
 *
 * Pure TypeScript (zero Three.js / DOM dependencies) so every state transition,
 * collision check, traffic simulation step, and save migration runs identically
 * in browser, headless tests, and future desktop builds.
 */

export type VehicleLifecycleState =
  | 'NOT_INITIALIZED'
  | 'LOADING'
  | 'ACTIVE'
  | 'INACTIVE'
  | 'DISPOSED';

export type VehicleCategory =
  | 'sedan'
  | 'hatchback'
  | 'taxi'
  | 'service'
  | 'bus'
  | 'train'
  | 'ferry';

export type VehicleControlOwner = 'player' | 'npc' | 'none';
export type VehicleTransmissionGear = 'P' | 'R' | 'N' | 'D';
export type VehicleCameraMode = 'chase' | 'far-chase' | 'hood';
export type VehicleLodTier = 'NEAR' | 'MID' | 'FAR';

export interface VehicleLightingState {
  headlights: boolean;
  tailLights: boolean;
  brakeLights: boolean;
  reverseLights: boolean;
  leftIndicator: boolean;
  rightIndicator: boolean;
  interiorLight: boolean;
}

export interface VehicleCustomizationConfig {
  paintId: string;
  paintHex: number;
  wheelFinishId: string;
  wheelHex: number;
  trimFinishId: string;
  trimHex: number;
  spoilerEnabled: boolean;
}

export interface VehiclePaintOption {
  id: string;
  label: string;
  hex: number;
  roughness: number;
  metalness: number;
}

export interface VehicleFinishOption {
  id: string;
  label: string;
  hex: number;
  metalness: number;
  roughness: number;
}

export const VEHICLE_PAINT_OPTIONS: VehiclePaintOption[] = [
  { id: 'graphite', label: 'Obsidian Graphite', hex: 0x161b22, roughness: 0.44, metalness: 0.25 },
  { id: 'silver', label: 'Savile Silver', hex: 0x8b949e, roughness: 0.28, metalness: 0.65 },
  { id: 'racing-green', label: 'British Green', hex: 0x1e5c42, roughness: 0.42, metalness: 0.18 },
  { id: 'midnight', label: 'Thames Navy', hex: 0x1b355e, roughness: 0.40, metalness: 0.22 },
  { id: 'burgundy', label: 'Caledonia Wine', hex: 0x6b222e, roughness: 0.42, metalness: 0.18 },
  { id: 'heritage-gold', label: 'London Taxi Gold', hex: 0xd7a52b, roughness: 0.3, metalness: 0.54 },
];

export const VEHICLE_WHEEL_FINISHES: VehicleFinishOption[] = [
  { id: 'alloy', label: 'Brushed Alloy', hex: 0xa6aab0, metalness: 0.88, roughness: 0.24 },
  { id: 'anthracite', label: 'Gunmetal Forged', hex: 0x3b4048, metalness: 0.82, roughness: 0.32 },
  { id: 'brass', label: 'Champagne Satin', hex: 0xc6a667, metalness: 0.85, roughness: 0.28 },
];

export const VEHICLE_TRIM_FINISHES: VehicleFinishOption[] = [
  { id: 'chrome', label: 'Brightwork Chrome', hex: 0xb8bec6, metalness: 0.92, roughness: 0.18 },
  { id: 'shadowline', label: 'Shadowline Black', hex: 0x1b1e23, metalness: 0.45, roughness: 0.45 },
];

export interface VehiclePhysicsConfig {
  massKg: number;
  wheelBaseMeters: number;
  trackWidthMeters: number;
  wheelRadiusMeters: number;
  halfWidthMeters: number;
  halfLengthMeters: number;
  maxForwardSpeedMps: number;
  maxReverseSpeedMps: number;
  accelForceMps2: number;
  brakeDecelMps2: number;
  reverseAccelMps2: number;
  rollingResistance: number;
  aeroDrag: number;
  maxSteerAngleRad: number;
  steerSpeedRadPerSec: number;
}

export interface VehicleSuspensionState {
  pitchRad: number; // positive = nose up under accel
  rollRad: number; // lean during cornering
  verticalBounceM: number;
}

export interface VehiclePhysicsInput {
  throttle: number; // 0..1 forward
  brake: number; // 0..1 brake / reverse
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
}

export interface VehicleEntityState {
  id: string;
  modelId: 'executive-sedan' | 'city-hatchback' | 'london-taxi' | 'service-van' | 'amg-gt-r' | 'bmw-m4' | 'bugatti-brouillard' | 'classic-corvette';
  displayName: string;
  category: VehicleCategory;
  chunkId: string;
  persistent: boolean;
  lifecycle: VehicleLifecycleState;
  lod: VehicleLodTier;

  // World kinematics
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedMps: number; // signed longitudinal speed (+ forward, - reverse)
  steerAngleRad: number; // actual front-wheel steer angle
  wheelSpinRad: number; // cumulative wheel roll rotation
  throttleInput: number;
  brakeInput: number;
  handbrakeEngaged: boolean;
  gear: VehicleTransmissionGear;
  engineRunning: boolean;
  parked: boolean;
  condition: number; // 0..100 structural condition

  // Occupancy
  occupancy: VehicleControlOwner;
  driverId: string | null;

  // Lighting, suspension & appearance
  lighting: VehicleLightingState;
  suspension: VehicleSuspensionState;
  customization: VehicleCustomizationConfig;
  physics: VehiclePhysicsConfig;

  // Road-aware AI traffic state (used when occupancy === 'npc')
  routeNodeIds: string[];
  routeIndex: number;
  targetSpeedMps: number;
  trafficWaitTimer: number;
  roadSurface: string;
}

export interface VehicleComponentReport {
  wheelCount: number;
  hasFrontSteerPivots: boolean;
  hasHeadlights: boolean;
  hasBrakeLights: boolean;
  hasReverseLights: boolean;
  hasIndicators: boolean;
  hasInteriorDashboard: boolean;
  missingComponents: string[];
}

export interface PersistedVehicleRecord {
  schemaVersion: '1.0.0';
  id: string;
  modelId: VehicleEntityState['modelId'];
  displayName: string;
  category: VehicleCategory;
  chunkId: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  parked: boolean;
  condition: number;
  headlights: boolean;
  occupiedByPlayer: boolean;
  customization: VehicleCustomizationConfig;
}

/**
 * Reusable contract for future multi-modal public transportation (buses/trains/ferries).
 * Only modes with real available models and valid route geometry should set `assetAvailable: true`.
 */
export interface PublicTransportModeContract {
  mode: 'bus' | 'train' | 'ferry';
  assetAvailable: boolean;
  routeDataAvailable: boolean;
  unavailableReason: string | null;
}

export interface VehicleHudSnapshot {
  active: boolean;
  vehicleId: string | null;
  vehicleName: string;
  category: VehicleCategory | null;
  speedKmh: number;
  gear: VehicleTransmissionGear;
  parked: boolean;
  handbrake: boolean;
  headlights: boolean;
  leftIndicator: boolean;
  rightIndicator: boolean;
  vehicleCameraMode: VehicleCameraMode;
  condition: number;
  roadSurface: string;
  activeTrafficCount: number;
  customization: VehicleCustomizationConfig | null;
  componentSummary: string;
}

export function createDefaultCustomization(paintId = 'graphite'): VehicleCustomizationConfig {
  const paint = VEHICLE_PAINT_OPTIONS.find((p) => p.id === paintId) ?? VEHICLE_PAINT_OPTIONS[0];
  const wheel = VEHICLE_WHEEL_FINISHES[0];
  const trim = VEHICLE_TRIM_FINISHES[0];
  return {
    paintId: paint.id,
    paintHex: paint.hex,
    wheelFinishId: wheel.id,
    wheelHex: wheel.hex,
    trimFinishId: trim.id,
    trimHex: trim.hex,
    spoilerEnabled: false,
  };
}

export function createDefaultPhysicsConfig(category: VehicleCategory): VehiclePhysicsConfig {
  if (category === 'hatchback') {
    return {
      massKg: 1220,
      wheelBaseMeters: 2.52,
      trackWidthMeters: 1.58,
      wheelRadiusMeters: 0.32,
      halfWidthMeters: 0.92,
      halfLengthMeters: 2.05,
      maxForwardSpeedMps: 21,
      maxReverseSpeedMps: 7,
      accelForceMps2: 7.4,
      brakeDecelMps2: 18,
      reverseAccelMps2: 5.5,
      rollingResistance: 0.65,
      aeroDrag: 0.016,
      maxSteerAngleRad: 0.56,
      steerSpeedRadPerSec: 3.1,
    };
  }
  if (category === 'taxi') {
    return {
      massKg: 1820,
      wheelBaseMeters: 2.86,
      trackWidthMeters: 1.72,
      wheelRadiusMeters: 0.35,
      halfWidthMeters: 1.0,
      halfLengthMeters: 2.38,
      maxForwardSpeedMps: 20,
      maxReverseSpeedMps: 6.5,
      accelForceMps2: 6.6,
      brakeDecelMps2: 17,
      reverseAccelMps2: 5.0,
      rollingResistance: 0.72,
      aeroDrag: 0.019,
      maxSteerAngleRad: 0.6,
      steerSpeedRadPerSec: 2.9,
    };
  }
  return {
    massKg: 1580,
    wheelBaseMeters: 2.84,
    trackWidthMeters: 1.72,
    wheelRadiusMeters: 0.36,
    halfWidthMeters: 0.98,
    halfLengthMeters: 2.32,
    maxForwardSpeedMps: 25, // 90 km/h city-grand-tourer cap
    maxReverseSpeedMps: 7.5,
    accelForceMps2: 8.6,
    brakeDecelMps2: 20.5,
    reverseAccelMps2: 6.0,
    rollingResistance: 0.58,
    aeroDrag: 0.014,
    maxSteerAngleRad: 0.54,
    steerSpeedRadPerSec: 2.85,
  };
}
