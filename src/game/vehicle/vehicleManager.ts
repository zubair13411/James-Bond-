/**
 * Canonical Vehicle Lifecycle, Occupancy, Customization & Persistence Manager.
 *
 * Guarantees stable vehicle IDs, single driver ownership, zero duplicate spawns,
 * chunk-unload safety (occupied player vehicles are never evicted), and clean
 * save/load restoration with collision validation.
 */

import type { OsmBuilding } from '../../shared/types/atlas';
import type { SpatialHashGrid } from '../../geospatial/spatialIndex';
import { findCollidingBuildingIndexed, latLonToLocal, localToLatLon } from '../../geospatial/transforms';
import { checkVehicleBuildingCollision, resolveSafeVehicleExitPosition } from './vehiclePhysics';
import {
  createDefaultCustomization,
  createDefaultPhysicsConfig,
  createDefaultPhysicsConfigForModel,
  type PersistedVehicleRecord,
  type PublicTransportModeContract,
  VEHICLE_PAINT_OPTIONS,
  VEHICLE_TRIM_FINISHES,
  VEHICLE_WHEEL_FINISHES,
  type VehicleCameraMode,
  type VehicleCustomizationConfig,
  type VehicleEntityState,
  type VehicleHudSnapshot,
} from './vehicleTypes';

export const PLAYER_PRIMARY_VEHICLE_ID = 'vehicle-player-sedan';

export const PUBLIC_TRANSPORT_CONTRACTS: PublicTransportModeContract[] = [
  {
    mode: 'bus',
    assetAvailable: false,
    routeDataAvailable: true,
    unavailableReason: 'Dedicated London/Edinburgh bus 3D asset pack not yet bundled.',
  },
  {
    mode: 'train',
    assetAvailable: false,
    routeDataAvailable: true,
    unavailableReason: 'Rail tracks render from OSM corridors; rolling stock 3D models pending.',
  },
  {
    mode: 'ferry',
    assetAvailable: false,
    routeDataAvailable: false,
    unavailableReason: 'Waterway ferry timetable data not yet ingested.',
  },
];

export class VehicleRegistryManager {
  private readonly vehicles = new Map<string, VehicleEntityState>();
  private activePlayerVehicleId: string | null = null;
  private vehicleCameraMode: VehicleCameraMode = 'chase';

  public get size(): number {
    return this.vehicles.size;
  }

  public getActivePlayerVehicleId(): string | null {
    return this.activePlayerVehicleId;
  }

  public getActivePlayerVehicle(): VehicleEntityState | null {
    if (!this.activePlayerVehicleId) return null;
    return this.vehicles.get(this.activePlayerVehicleId) ?? null;
  }

  public getVehicleCameraMode(): VehicleCameraMode {
    return this.vehicleCameraMode;
  }

  public cycleVehicleCameraMode(): VehicleCameraMode {
    const order: VehicleCameraMode[] = ['chase', 'far-chase', 'hood'];
    const idx = order.indexOf(this.vehicleCameraMode);
    this.vehicleCameraMode = order[(idx + 1) % order.length];
    return this.vehicleCameraMode;
  }

  public setVehicleCameraMode(mode: VehicleCameraMode): void {
    this.vehicleCameraMode = mode;
  }

  public getVehicle(id: string): VehicleEntityState | undefined {
    return this.vehicles.get(id);
  }

  public getAllVehicles(): VehicleEntityState[] {
    return Array.from(this.vehicles.values());
  }

  public registerVehicle(vehicle: VehicleEntityState): VehicleEntityState {
    // Prevent duplicate instances: update existing live entity safely
    const existing = this.vehicles.get(vehicle.id);
    if (existing) {
      existing.chunkId = vehicle.chunkId;
      existing.lifecycle = 'ACTIVE';
      return existing;
    }
    vehicle.lifecycle = 'LOADING';
    vehicle.lifecycle = 'ACTIVE';
    this.vehicles.set(vehicle.id, vehicle);
    return vehicle;
  }

  public ensurePlayerSedan(
    chunkId: string,
    x: number,
    z: number,
    yaw: number,
    headlights = false
  ): VehicleEntityState {
    const existing = this.vehicles.get(PLAYER_PRIMARY_VEHICLE_ID);
    if (existing) {
      existing.chunkId = chunkId;
      existing.x = x;
      existing.z = z;
      existing.yaw = yaw;
      existing.speedMps = 0;
      existing.steerAngleRad = 0;
      existing.parked = true;
      existing.gear = 'P';
      existing.engineRunning = false;
      existing.occupancy = 'none';
      existing.driverId = null;
      existing.lighting.headlights = headlights;
      existing.lighting.tailLights = headlights;
      existing.lighting.brakeLights = false;
      existing.lighting.reverseLights = false;
      existing.lifecycle = 'ACTIVE';
      return existing;
    }

    const sedan: VehicleEntityState = {
      id: PLAYER_PRIMARY_VEHICLE_ID,
      modelId: 'amg-gt-r',
      displayName: 'AMG GT R',
      category: 'sedan',
      chunkId,
      persistent: true,
      lifecycle: 'ACTIVE',
      lod: 'NEAR',
      x,
      y: 0,
      z,
      yaw,
      speedMps: 0,
      steerAngleRad: 0,
      wheelSpinRad: 0,
      throttleInput: 0,
      brakeInput: 0,
      handbrakeEngaged: false,
      gear: 'P',
      engineRunning: false,
      parked: true,
      condition: 100,
      occupancy: 'none',
      driverId: null,
      lighting: {
        headlights,
        tailLights: headlights,
        brakeLights: false,
        reverseLights: false,
        leftIndicator: false,
        rightIndicator: false,
        interiorLight: false,
      },
      suspension: { pitchRad: 0, rollRad: 0, verticalBounceM: 0 },
      customization: createDefaultCustomization('graphite'),
      physics: createDefaultPhysicsConfigForModel('amg-gt-r', 'sedan'),
      routeNodeIds: [],
      routeIndex: 0,
      targetSpeedMps: 0,
      trafficWaitTimer: 0,
      roadSurface: 'asphalt',
    };
    return this.registerVehicle(sedan);
  }

  public removeVehicle(id: string): boolean {
    const v = this.vehicles.get(id);
    if (!v) return false;
    if (this.activePlayerVehicleId === id) {
      this.activePlayerVehicleId = null;
    }
    v.lifecycle = 'DISPOSED';
    return this.vehicles.delete(id);
  }

  /**
   * Cleans up ambient traffic vehicles owned by an unloaded chunk while strictly
   * preserving any player-occupied or primary persistent vehicle.
   */
  public unloadChunkVehicles(chunkId: string): string[] {
    const removed: string[] = [];
    for (const v of Array.from(this.vehicles.values())) {
      if (v.chunkId !== chunkId) continue;
      if (v.id === this.activePlayerVehicleId || v.persistent) continue;
      this.removeVehicle(v.id);
      removed.push(v.id);
    }
    return removed;
  }

  public findNearestAccessibleVehicle(playerX: number, playerZ: number, maxDist = 4.2): VehicleEntityState | null {
    let best: VehicleEntityState | null = null;
    let bestDist = maxDist;
    for (const v of this.vehicles.values()) {
      if (v.lifecycle !== 'ACTIVE') continue;
      if (v.occupancy === 'npc') continue; // only driveable civilian/player vehicles
      const d = Math.hypot(playerX - v.x, playerZ - v.z);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  public enterVehicle(vehicleId: string, playerId = 'player'): boolean {
    const v = this.vehicles.get(vehicleId);
    if (!v || v.lifecycle !== 'ACTIVE') return false;
    if (v.occupancy !== 'none') return false; // Prevent duplicate drivers
    if (this.activePlayerVehicleId && this.activePlayerVehicleId !== vehicleId) return false;

    v.occupancy = 'player';
    v.driverId = playerId;
    v.engineRunning = true;
    v.parked = false;
    v.gear = 'D';
    v.lighting.interiorLight = true;
    this.activePlayerVehicleId = vehicleId;
    return true;
  }

  public exitPlayerVehicle(
    buildingGrid: SpatialHashGrid<OsmBuilding>
  ): { exited: boolean; x: number; z: number; reason?: string } {
    const v = this.getActivePlayerVehicle();
    if (!v) return { exited: false, x: 0, z: 0, reason: 'No active vehicle' };

    const safePos = resolveSafeVehicleExitPosition(v, buildingGrid, this.getAllVehicles());
    if (!safePos) {
      return {
        exited: false,
        x: v.x,
        z: v.z,
        reason: 'Doors blocked — move slightly clear of buildings before exiting',
      };
    }

    v.occupancy = 'none';
    v.driverId = null;
    v.throttleInput = 0;
    v.brakeInput = 0;
    v.handbrakeEngaged = false;
    v.lighting.brakeLights = false;
    v.lighting.reverseLights = false;
    v.lighting.interiorLight = false;
    v.lighting.leftIndicator = false;
    v.lighting.rightIndicator = false;
    if (Math.abs(v.speedMps) < 2.5) {
      v.speedMps = 0;
      v.parked = true;
      v.gear = 'P';
      v.engineRunning = false;
    } else {
      v.gear = 'N';
    }
    this.activePlayerVehicleId = null;
    return { exited: true, x: safePos.x, z: safePos.z };
  }

  public toggleHeadlights(vehicleId?: string): boolean | null {
    const v = vehicleId ? this.vehicles.get(vehicleId) : this.getActivePlayerVehicle();
    if (!v) return null;
    v.lighting.headlights = !v.lighting.headlights;
    v.lighting.tailLights = v.lighting.headlights || v.lighting.brakeLights;
    return v.lighting.headlights;
  }

  public toggleIndicator(side: 'left' | 'right', vehicleId?: string): boolean {
    const v = vehicleId ? this.vehicles.get(vehicleId) : this.getActivePlayerVehicle();
    if (!v) return false;
    if (side === 'left') {
      v.lighting.leftIndicator = !v.lighting.leftIndicator;
      if (v.lighting.leftIndicator) v.lighting.rightIndicator = false;
      return v.lighting.leftIndicator;
    }
    v.lighting.rightIndicator = !v.lighting.rightIndicator;
    if (v.lighting.rightIndicator) v.lighting.leftIndicator = false;
    return v.lighting.rightIndicator;
  }

  public toggleParkingBrake(vehicleId?: string): boolean {
    const v = vehicleId ? this.vehicles.get(vehicleId) : this.getActivePlayerVehicle();
    if (!v) return false;
    if (Math.abs(v.speedMps) > 1.2) return false;
    v.speedMps = 0;
    v.parked = !v.parked;
    v.gear = v.parked ? 'P' : 'D';
    return v.parked;
  }

  public applyCustomization(
    vehicleId: string,
    patch: Partial<Pick<VehicleCustomizationConfig, 'paintId' | 'wheelFinishId' | 'trimFinishId' | 'spoilerEnabled'>>
  ): VehicleCustomizationConfig | null {
    const v = this.vehicles.get(vehicleId);
    if (!v) return null;
    const next = { ...v.customization };
    if (patch.paintId) {
      const found = VEHICLE_PAINT_OPTIONS.find((p) => p.id === patch.paintId);
      if (found) {
        next.paintId = found.id;
        next.paintHex = found.hex;
      }
    }
    if (patch.wheelFinishId) {
      const found = VEHICLE_WHEEL_FINISHES.find((w) => w.id === patch.wheelFinishId);
      if (found) {
        next.wheelFinishId = found.id;
        next.wheelHex = found.hex;
      }
    }
    if (patch.trimFinishId) {
      const found = VEHICLE_TRIM_FINISHES.find((t) => t.id === patch.trimFinishId);
      if (found) {
        next.trimFinishId = found.id;
        next.trimHex = found.hex;
      }
    }
    if (typeof patch.spoilerEnabled === 'boolean') {
      next.spoilerEnabled = patch.spoilerEnabled;
    }
    v.customization = next;
    return { ...next };
  }

  public buildHudSnapshot(): VehicleHudSnapshot {
    const v = this.getActivePlayerVehicle();
    const activeTrafficCount = Array.from(this.vehicles.values()).filter(
      (item) => item.occupancy === 'npc' && item.lifecycle === 'ACTIVE'
    ).length;

    if (!v) {
      const primary = this.vehicles.get(PLAYER_PRIMARY_VEHICLE_ID);
      return {
        active: false,
        vehicleId: primary?.id ?? null,
        vehicleName: primary?.displayName ?? 'Executive Sedan',
        category: primary?.category ?? null,
        speedKmh: 0,
        gear: primary?.gear ?? 'P',
        parked: primary?.parked ?? true,
        handbrake: false,
        headlights: primary?.lighting.headlights ?? false,
        leftIndicator: false,
        rightIndicator: false,
        vehicleCameraMode: this.vehicleCameraMode,
        condition: primary ? Math.round(primary.condition) : 100,
        roadSurface: primary?.roadSurface ?? 'asphalt',
        activeTrafficCount,
        customization: primary ? { ...primary.customization } : null,
        componentSummary: primary
          ? `${primary.category.toUpperCase()} · 4-Wheel Independent Steer · ABS`
          : '',
      };
    }

    return {
      active: true,
      vehicleId: v.id,
      vehicleName: v.displayName,
      category: v.category,
      speedKmh: Math.round(Math.abs(v.speedMps) * 3.6),
      gear: v.gear,
      parked: v.parked,
      handbrake: v.handbrakeEngaged,
      headlights: v.lighting.headlights,
      leftIndicator: v.lighting.leftIndicator,
      rightIndicator: v.lighting.rightIndicator,
      vehicleCameraMode: this.vehicleCameraMode,
      condition: Math.round(v.condition),
      roadSurface: v.roadSurface,
      activeTrafficCount,
      customization: { ...v.customization },
      componentSummary: `${v.category.toUpperCase()} · 4-Wheel Independent Steer · ABS`,
    };
  }

  public exportPersistedVehicles(originLat: number, originLon: number): PersistedVehicleRecord[] {
    const out: PersistedVehicleRecord[] = [];
    for (const v of this.vehicles.values()) {
      if (!v.persistent || v.lifecycle === 'DISPOSED') continue;
      const ll = localToLatLon(v.x, v.z, originLat, originLon);
      out.push({
        schemaVersion: '1.0.0',
        id: v.id,
        modelId: v.modelId,
        displayName: v.displayName,
        category: v.category,
        chunkId: v.chunkId,
        lat: ll.lat,
        lon: ll.lon,
        x: Number(v.x.toFixed(2)),
        y: Number(v.y.toFixed(2)),
        z: Number(v.z.toFixed(2)),
        yaw: Number(v.yaw.toFixed(4)),
        parked: v.parked,
        condition: Math.round(v.condition),
        headlights: v.lighting.headlights,
        occupiedByPlayer: v.id === this.activePlayerVehicleId,
        customization: { ...v.customization },
      });
    }
    return out;
  }

  public importPersistedVehicles(
    records: PersistedVehicleRecord[] | undefined,
    activeChunkOriginLat: number,
    activeChunkOriginLon: number,
    activeChunkId: string,
    buildingGrid: SpatialHashGrid<OsmBuilding>
  ): number {
    if (!Array.isArray(records) || records.length === 0) return 0;
    let restored = 0;

    for (const rec of records) {
      if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string') continue;
      // Reproject using saved lat/lon into the active chunk's local frame so vehicles restore accurately
      let x = typeof rec.x === 'number' && Number.isFinite(rec.x) ? rec.x : 0;
      let z = typeof rec.z === 'number' && Number.isFinite(rec.z) ? rec.z : 0;
      if (typeof rec.lat === 'number' && typeof rec.lon === 'number' && Number.isFinite(rec.lat) && Number.isFinite(rec.lon)) {
        const local = latLonToLocal(rec.lat, rec.lon, activeChunkOriginLat, activeChunkOriginLon);
        x = local.x;
        z = local.z;
      }
      const yaw = typeof rec.yaw === 'number' && Number.isFinite(rec.yaw) ? rec.yaw : 0;

      const v = this.vehicles.get(rec.id) ?? this.ensurePlayerSedan(activeChunkId, x, z, yaw, Boolean(rec.headlights));
      // Migrate legacy primary-sedan saves to the new AMG GT R launch vehicle.
      // Non-primary saved vehicles retain their stored model identity.
      if (rec.id === PLAYER_PRIMARY_VEHICLE_ID && (rec.modelId === 'executive-sedan' || rec.modelId === 'city-hatchback')) {
        v.modelId = 'amg-gt-r';
        v.displayName = 'AMG GT R';
        v.category = 'sedan';
        v.physics = createDefaultPhysicsConfigForModel('amg-gt-r', 'sedan');
      }
      const p = v.physics;
      const blocked =
        checkVehicleBuildingCollision(x, z, yaw, p.halfWidthMeters, p.halfLengthMeters, buildingGrid) ||
        findCollidingBuildingIndexed(x, z, 1.5, buildingGrid);

      if (!blocked) {
        v.x = x;
        v.z = z;
        v.yaw = yaw;
      }
      v.chunkId = activeChunkId;
      v.speedMps = 0;
      v.condition = typeof rec.condition === 'number' ? Math.max(25, Math.min(100, rec.condition)) : 100;
      v.parked = typeof rec.parked === 'boolean' ? rec.parked : true;
      v.lighting.headlights = Boolean(rec.headlights);
      v.lighting.tailLights = v.lighting.headlights;

      if (rec.customization) {
        this.applyCustomization(v.id, rec.customization);
      }

      if (rec.occupiedByPlayer) {
        this.enterVehicle(v.id, 'player');
      } else if (this.activePlayerVehicleId === v.id) {
        this.activePlayerVehicleId = null;
        v.occupancy = 'none';
        v.driverId = null;
      }
      restored++;
    }
    return restored;
  }

  public clear(): void {
    this.activePlayerVehicleId = null;
    this.vehicles.clear();
  }
}
