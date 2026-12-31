/**
 * Deterministic Vehicle Physics, Collision, Wheel Synchronization & Safe Exit Solver.
 *
 * Uses a sub-stepped bicycle kinematic model with mass-aware traction,
 * aerodynamic drag, rolling resistance, speed-dependent steering, suspension
 * pitch/roll response, and oriented bounding-hull collision checks against
 * OSM buildings and other vehicles.
 *
 * Pure TypeScript (zero Three.js / DOM dependencies).
 */

import type { OsmArea, OsmBuilding, OsmRoad } from '../../shared/types/atlas';
import type { SpatialHashGrid } from '../../geospatial/spatialIndex';
import { findCollidingBuildingIndexed } from '../../geospatial/transforms';
import { getRoadSurfaceProfile, isVehicleFootprintInWater, type VehicleWorldSpatialIndex } from './roadSurface';
import type { VehicleEntityState, VehiclePhysicsInput } from './vehicleTypes';

export interface VehicleStepOutcome {
  collidedBuilding: boolean;
  collidedWater: boolean;
  collidedVehicleId: string | null;
  brakingHard: boolean;
  speedDeltaMps: number;
}

const MAX_PHYSICS_SUBSTEP_SEC = 1 / 60;

/**
 * Checks whether a vehicle's oriented hull (front bumper, center, rear bumper)
 * intersects any solid building footprint in `buildingGrid`.
 */
export function checkVehicleBuildingCollision(
  x: number,
  z: number,
  yaw: number,
  halfWidth: number,
  halfLength: number,
  buildingGrid: SpatialHashGrid<OsmBuilding>
): OsmBuilding | null {
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);
  const probeOffset = Math.max(0.5, halfLength - halfWidth * 0.7);
  const probeRadius = Math.max(0.75, halfWidth * 0.92);

  return (
    findCollidingBuildingIndexed(x, z, probeRadius, buildingGrid) ??
    findCollidingBuildingIndexed(x + fwdX * probeOffset, z + fwdZ * probeOffset, probeRadius, buildingGrid) ??
    findCollidingBuildingIndexed(x - fwdX * probeOffset, z - fwdZ * probeOffset, probeRadius, buildingGrid)
  );
}

/**
 * Sub-stepped deterministic vehicle physics update.
 */
export function stepVehiclePhysics(
  vehicle: VehicleEntityState,
  rawInput: VehiclePhysicsInput,
  buildingGrid: SpatialHashGrid<OsmBuilding>,
  otherVehicles: ReadonlyArray<VehicleEntityState>,
  worldBoundMeters: number,
  dtRaw: number,
  waterAreas: readonly OsmArea[] = [],
  roads: readonly OsmRoad[] = [],
  worldIndex?: VehicleWorldSpatialIndex
): VehicleStepOutcome {
  const dtTotal = Math.min(Math.max(dtRaw, 0.001), 0.1);
  const substeps = Math.max(1, Math.ceil(dtTotal / MAX_PHYSICS_SUBSTEP_SEC));
  const dt = dtTotal / substeps;
  const p = vehicle.physics;

  const throttle = Math.max(0, Math.min(1, rawInput.throttle));
  const brake = Math.max(0, Math.min(1, rawInput.brake));
  const steerCmd = Math.max(-1, Math.min(1, rawInput.steer));
  const initialSpeed = vehicle.speedMps;

  let collidedBuilding = false;
  let collidedWater = false;
  let collidedVehicleId: string | null = null;
  const surfaceProfile = getRoadSurfaceProfile(vehicle.roadSurface);

  let brakingHard = false;

  for (let s = 0; s < substeps; s++) {
    // 1. Speed-dependent steering limit (high-speed stability curve)
    const speedFactor = Math.min(1, Math.abs(vehicle.speedMps) / Math.max(1, p.maxForwardSpeedMps));
    const effectiveMaxSteer = p.maxSteerAngleRad * (1 - 0.52 * speedFactor);
    const targetSteerAngle = -steerCmd * effectiveMaxSteer; // positive = front wheels turn left (+yaw)
    const steerDiff = targetSteerAngle - vehicle.steerAngleRad;
    const maxSteerStep = p.steerSpeedRadPerSec * dt;
    if (Math.abs(steerDiff) <= maxSteerStep) {
      vehicle.steerAngleRad = targetSteerAngle;
    } else {
      vehicle.steerAngleRad += Math.sign(steerDiff) * maxSteerStep;
    }

    // 2. Longitudinal forces (engine / brake / reverse / handbrake / drag / rolling resistance)
    const massScale = 1580 / Math.max(700, p.massKg);
    let longAccel = 0;
    const surfaceGrip = surfaceProfile.grip;

    if (rawInput.handbrake) {
      vehicle.handbrakeEngaged = true;
      if (Math.abs(vehicle.speedMps) > 0.08) {
        longAccel -= Math.sign(vehicle.speedMps) * p.brakeDecelMps2 * 1.15 * surfaceGrip;
        brakingHard = Math.abs(vehicle.speedMps) > 4.5;
      } else {
        vehicle.speedMps = 0;
      }
    } else {
      vehicle.handbrakeEngaged = false;
      if (throttle > 0.02) {
        if (vehicle.speedMps < -0.5) {
          // Switching from reverse -> brake strongly first
          longAccel += p.brakeDecelMps2 * throttle * surfaceGrip;
          brakingHard = true;
        } else {
          longAccel += p.accelForceMps2 * throttle * massScale * surfaceGrip;
        }
      }

      if (brake > 0.02) {
        if (vehicle.speedMps > 0.45) {
          // Forward braking
          longAccel -= p.brakeDecelMps2 * brake * surfaceGrip;
          brakingHard = Math.abs(vehicle.speedMps) > 5.0;
        } else {
          // Engaged Reverse gear
          longAccel -= p.reverseAccelMps2 * brake * massScale * surfaceGrip;
        }
      }
    }

    // Natural rolling resistance + quadratic aero drag
    if (Math.abs(vehicle.speedMps) > 0.01) {
      const sign = Math.sign(vehicle.speedMps);
      longAccel -= sign * p.rollingResistance;
      longAccel -= vehicle.speedMps * Math.abs(vehicle.speedMps) * p.aeroDrag;
    }

    const prevSpeed = vehicle.speedMps;
    let nextSpeed = prevSpeed + longAccel * dt;
    // Prevent oscillation through zero when coasting to stop
    if (throttle < 0.02 && (brake < 0.02 || rawInput.handbrake) && Math.sign(prevSpeed) !== Math.sign(nextSpeed)) {
      if (Math.abs(nextSpeed) < 0.35) nextSpeed = 0;
    }
    vehicle.speedMps = Math.max(-p.maxReverseSpeedMps, Math.min(p.maxForwardSpeedMps, nextSpeed));

    // Update automatic transmission gear indicator from actual kinematics
    if (vehicle.parked && Math.abs(vehicle.speedMps) < 0.15) {
      vehicle.gear = 'P';
    } else if (vehicle.speedMps < -0.2 || (brake > 0.15 && Math.abs(vehicle.speedMps) <= 0.45)) {
      vehicle.gear = 'R';
    } else if (Math.abs(vehicle.speedMps) > 0.25 || throttle > 0.05) {
      vehicle.gear = 'D';
      vehicle.parked = false;
    } else {
      vehicle.gear = vehicle.occupancy === 'player' ? 'D' : 'N';
    }

    // 3. Bicycle yaw integration: yawRate = (v / L) * tan(steerAngle)
    if (Math.abs(vehicle.speedMps) > 0.06) {
      const angularRate = (vehicle.speedMps / p.wheelBaseMeters) * Math.tan(vehicle.steerAngleRad);
      // Slight understeer damping during handbrake slide
      const yawStep = angularRate * (rawInput.handbrake ? 1.18 : 1.0) * dt;
      vehicle.yaw += yawStep;
      // Keep yaw bounded [-PI, PI]
      while (vehicle.yaw > Math.PI) vehicle.yaw -= Math.PI * 2;
      while (vehicle.yaw < -Math.PI) vehicle.yaw += Math.PI * 2;
    }

    // 4. Advance world XY(XZ) with building & vehicle collision resolution
    const dx = -Math.sin(vehicle.yaw) * vehicle.speedMps * dt;
    const dz = -Math.cos(vehicle.yaw) * vehicle.speedMps * dt;
    const candX = Math.max(-worldBoundMeters, Math.min(worldBoundMeters, vehicle.x + dx));
    const candZ = Math.max(-worldBoundMeters, Math.min(worldBoundMeters, vehicle.z + dz));

    const hitBuilding = checkVehicleBuildingCollision(
      candX,
      candZ,
      vehicle.yaw,
      p.halfWidthMeters,
      p.halfLengthMeters,
      buildingGrid
    );
    const hitWater = !hitBuilding && (worldIndex
      ? worldIndex.isVehicleFootprintInWater(candX, candZ, vehicle.yaw, p.halfWidthMeters, p.halfLengthMeters)
      : isVehicleFootprintInWater(candX, candZ, vehicle.yaw, p.halfWidthMeters, p.halfLengthMeters, waterAreas, roads));

    if (hitWater) {
      collidedWater = true;
      vehicle.speedMps = 0;
      vehicle.suspension.verticalBounceM = 0;
      vehicle.lighting.brakeLights = true;
    } else if (!hitBuilding) {
      let blockedByVehicle = false;
      for (const other of otherVehicles) {
        if (other.id === vehicle.id || other.lifecycle === 'DISPOSED') continue;
        const ox = candX - other.x;
        const oz = candZ - other.z;
        const minSep = p.halfLengthMeters * 0.55 + other.physics.halfLengthMeters * 0.55 + 0.6;
        const dist = Math.hypot(ox, oz);
        if (dist > 0.001 && dist < minSep) {
          blockedByVehicle = true;
          collidedVehicleId = other.id;
          // Gentle separation push without infinite collision loops
          const nx = ox / dist;
          const nz = oz / dist;
          const overlap = minSep - dist;
          const pushX = vehicle.x + nx * Math.min(0.25, overlap * 0.5);
          const pushZ = vehicle.z + nz * Math.min(0.25, overlap * 0.5);
          if (
            !checkVehicleBuildingCollision(
              pushX,
              pushZ,
              vehicle.yaw,
              p.halfWidthMeters,
              p.halfLengthMeters,
              buildingGrid
            )
          ) {
            vehicle.x = pushX;
            vehicle.z = pushZ;
          }
          vehicle.speedMps *= -0.18;
          if (Math.abs(prevSpeed) > 6) {
            vehicle.condition = Math.max(25, vehicle.condition - Math.min(4, Math.abs(prevSpeed) * 0.22));
          }
          break;
        }
      }
      if (!blockedByVehicle) {
        vehicle.x = candX;
        vehicle.z = candZ;
      }
    } else {
      collidedBuilding = true;
      // Try sliding along either axis independently so scraping a facade never traps the car
      const canSlideX = !checkVehicleBuildingCollision(
        candX,
        vehicle.z,
        vehicle.yaw,
        p.halfWidthMeters,
        p.halfLengthMeters,
        buildingGrid
      );
      const canSlideZ = !checkVehicleBuildingCollision(
        vehicle.x,
        candZ,
        vehicle.yaw,
        p.halfWidthMeters,
        p.halfLengthMeters,
        buildingGrid
      );
      if (canSlideX) {
        vehicle.x = candX;
        vehicle.speedMps *= 0.65;
      } else if (canSlideZ) {
        vehicle.z = candZ;
        vehicle.speedMps *= 0.65;
      } else {
        vehicle.speedMps *= -0.22;
      }
      if (Math.abs(prevSpeed) > 7) {
        vehicle.condition = Math.max(25, vehicle.condition - Math.min(5, Math.abs(prevSpeed) * 0.25));
      }
    }

    // 5. Wheel spin & suspension pitch/roll dynamics
    vehicle.wheelSpinRad = (vehicle.wheelSpinRad + (vehicle.speedMps / p.wheelRadiusMeters) * dt) % (Math.PI * 200);
    const targetPitch = Math.max(-0.045, Math.min(0.045, -longAccel * 0.0022));
    const latAccel = vehicle.speedMps * (vehicle.speedMps / p.wheelBaseMeters) * Math.tan(vehicle.steerAngleRad);
    const targetRoll = Math.max(-0.055, Math.min(0.055, -latAccel * 0.0045));
    const suspBlend = 1 - Math.exp(-9 * dt);
    vehicle.suspension.pitchRad += (targetPitch - vehicle.suspension.pitchRad) * suspBlend;
    vehicle.suspension.rollRad += (targetRoll - vehicle.suspension.rollRad) * suspBlend;
    const surfaceRumble = surfaceProfile.roughness * Math.min(1, Math.abs(vehicle.speedMps) / 7);
    vehicle.suspension.verticalBounceM =
      Math.abs(vehicle.speedMps) > 0.5
        ? Math.sin(vehicle.wheelSpinRad * (2.1 + surfaceProfile.roughness * 2.4)) *
          (0.0035 + surfaceRumble * 0.027)
        : 0;
  }

  vehicle.throttleInput = throttle;
  vehicle.brakeInput = brake;
  vehicle.lighting.brakeLights =
    vehicle.engineRunning &&
    (collidedWater || rawInput.handbrake || (brake > 0.05 && vehicle.speedMps > 0.2));
  vehicle.lighting.reverseLights = vehicle.engineRunning && vehicle.gear === 'R';
  vehicle.lighting.tailLights = vehicle.lighting.headlights || vehicle.lighting.brakeLights;

  return {
    collidedBuilding,
    collidedWater,
    collidedVehicleId,
    brakingHard,
    speedDeltaMps: vehicle.speedMps - initialSpeed,
  };
}

/**
 * Finds a safe unobstructed exit position beside or behind a vehicle so exiting
 * never spawns the player inside a wall, building footprint, or another vehicle.
 */
export function resolveSafeVehicleExitPosition(
  vehicle: VehicleEntityState,
  buildingGrid: SpatialHashGrid<OsmBuilding>,
  otherVehicles: ReadonlyArray<VehicleEntityState>
): { x: number; z: number } | null {
  const rightX = Math.cos(vehicle.yaw);
  const rightZ = -Math.sin(vehicle.yaw);
  const fwdX = -Math.sin(vehicle.yaw);
  const fwdZ = -Math.cos(vehicle.yaw);

  // Driver side (left in UK or standard left-door offset), passenger side, diagonals, rear, front
  const candidateOffsets: Array<[number, number]> = [
    [-rightX * 2.15, -rightZ * 2.15],
    [rightX * 2.15, rightZ * 2.15],
    [-rightX * 2.4 - fwdX * 1.4, -rightZ * 2.4 - fwdZ * 1.4],
    [rightX * 2.4 - fwdX * 1.4, rightZ * 2.4 - fwdZ * 1.4],
    [-fwdX * (vehicle.physics.halfLengthMeters + 1.35), -fwdZ * (vehicle.physics.halfLengthMeters + 1.35)],
    [fwdX * (vehicle.physics.halfLengthMeters + 1.35), fwdZ * (vehicle.physics.halfLengthMeters + 1.35)],
  ];

  for (const [ox, oz] of candidateOffsets) {
    const cx = vehicle.x + ox;
    const cz = vehicle.z + oz;
    if (findCollidingBuildingIndexed(cx, cz, 0.72, buildingGrid)) continue;
    const hitsCar = otherVehicles.some(
      (v) => v.id !== vehicle.id && Math.hypot(cx - v.x, cz - v.z) < v.physics.halfWidthMeters + 0.7
    );
    if (!hitsCar) return { x: cx, z: cz };
  }
  return null;
}
