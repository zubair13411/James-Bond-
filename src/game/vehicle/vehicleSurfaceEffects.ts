import * as THREE from 'three';
import type { WeatherMode } from '../../shared/types/atlas';
import type { VehicleEntityState } from './vehicleTypes';
import { getSurfaceParticleStrength } from './roadSurface';

interface SurfaceParticle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; lifetime: number;
  size: number; alpha: number;
  r: number; g: number; b: number;
}

/**
 * Lightweight pooled point-sprite system for tyre dust and wet-road spray.
 * It creates no per-frame meshes and is bounded to a fixed GPU particle buffer.
 */
export class VehicleSurfaceEffects {
  public readonly points: THREE.Points;
  private readonly capacity: number;
  private readonly particles: SurfaceParticle[];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly positionAttribute: THREE.BufferAttribute;
  private readonly colorAttribute: THREE.BufferAttribute;
  private readonly sizeAttribute: THREE.BufferAttribute;
  private readonly alphaAttribute: THREE.BufferAttribute;
  private readonly emitAccumulator = new Map<string, number>();
  private cursor = 0;
  private disposed = false;

  constructor(capacity = 360) {
    this.capacity = Math.max(80, Math.min(900, Math.floor(capacity)));
    this.particles = Array.from({ length: this.capacity }, () => ({
      x: 0, y: -1000, z: 0, vx: 0, vy: 0, vz: 0,
      age: 1, lifetime: 1, size: 0, alpha: 0, r: 1, g: 1, b: 1,
    }));
    this.positions = new Float32Array(this.capacity * 3);
    this.colors = new Float32Array(this.capacity * 3);
    this.sizes = new Float32Array(this.capacity);
    this.alphas = new Float32Array(this.capacity);
    this.positionAttribute = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.colorAttribute = new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttribute = new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttribute = new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.positionAttribute);
    geometry.setAttribute('aColor', this.colorAttribute);
    geometry.setAttribute('aSize', this.sizeAttribute);
    geometry.setAttribute('aAlpha', this.alphaAttribute);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (250.0 / max(1.0, -mvPosition.z)), 1.0, 30.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float radius = length(gl_PointCoord - vec2(0.5));
          float softEdge = 1.0 - smoothstep(0.16, 0.5, radius);
          gl_FragColor = vec4(vColor, vAlpha * softEdge);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.name = 'vehicle-road-dust-and-spray';
    this.points.frustumCulled = false;
    this.writeBuffers();
  }

  private emit(
    vehicle: VehicleEntityState,
    side: -1 | 1,
    dust: number,
    spray: number
  ): void {
    const speed = vehicle.speedMps;
    const localX = side * vehicle.physics.halfWidthMeters * 0.82;
    const localZ = vehicle.physics.halfLengthMeters * 0.56;
    const worldX = vehicle.x + Math.cos(vehicle.yaw) * localX + Math.sin(vehicle.yaw) * localZ;
    const worldZ = vehicle.z - Math.sin(vehicle.yaw) * localX + Math.cos(vehicle.yaw) * localZ;
    const wet = spray > 0.12;
    const tint = wet ? 0.72 + Math.random() * 0.18 : 0.55 + Math.random() * 0.18;
    const particle = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    particle.x = worldX;
    particle.y = 0.14 + Math.random() * 0.12;
    particle.z = worldZ;
    particle.vx = -Math.sin(vehicle.yaw) * speed * 0.12 + (Math.random() - 0.5) * (0.45 + dust);
    particle.vz = -Math.cos(vehicle.yaw) * speed * 0.12 + (Math.random() - 0.5) * (0.45 + dust);
    particle.vy = wet ? 0.38 + Math.random() * 0.55 : 0.58 + Math.random() * (0.55 + dust);
    particle.age = 0;
    particle.lifetime = wet ? 0.32 + Math.random() * 0.38 : 0.52 + Math.random() * (0.72 + dust * 0.3);
    particle.size = wet ? 0.08 + Math.random() * 0.12 : 0.12 + Math.random() * (0.2 + dust * 0.22);
    particle.alpha = wet ? 0.2 + spray * 0.2 : 0.12 + dust * 0.25;
    particle.r = wet ? tint * 0.8 : tint;
    particle.g = wet ? tint * 0.9 : tint * (0.9 + Math.random() * 0.05);
    particle.b = wet ? tint : tint * 0.78;
  }

  public update(
    deltaSeconds: number,
    vehicles: readonly VehicleEntityState[],
    weather: WeatherMode,
    cameraPosition?: THREE.Vector3
  ): void {
    if (this.disposed) return;
    const dt = Math.max(0, Math.min(deltaSeconds, 0.1));
    const visibleRadiusSq = 82 * 82;
    for (const vehicle of vehicles) {
      if (vehicle.lifecycle !== 'ACTIVE' || vehicle.parked || Math.abs(vehicle.speedMps) < 3.2) {
        this.emitAccumulator.delete(vehicle.id);
        continue;
      }
      if (cameraPosition && (vehicle.x - cameraPosition.x) ** 2 + (vehicle.z - cameraPosition.z) ** 2 > visibleRadiusSq) continue;
      const { dust, spray } = getSurfaceParticleStrength(vehicle.roadSurface, weather);
      const strength = Math.max(dust, spray);
      if (strength < 0.035) continue;
      let accumulated = (this.emitAccumulator.get(vehicle.id) ?? 0) + dt;
      const interval = Math.max(0.075, 0.34 / (0.35 + strength * Math.min(1.4, Math.abs(vehicle.speedMps) / 8)));
      if (accumulated >= interval) {
        accumulated -= interval;
        this.emit(vehicle, -1, dust, spray);
        this.emit(vehicle, 1, dust, spray);
        if (strength > 0.62 && Math.abs(vehicle.speedMps) > 8) this.emit(vehicle, Math.random() > 0.5 ? -1 : 1, dust, spray);
      }
      this.emitAccumulator.set(vehicle.id, accumulated);
    }

    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (p.age >= p.lifetime) continue;
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= dt * 0.9;
      p.vx *= 1 - dt * 0.5;
      p.vz *= 1 - dt * 0.5;
      const life = Math.max(0, 1 - p.age / p.lifetime);
      const fadeIn = Math.min(1, p.age / 0.09);
      p.alpha = life * fadeIn * (p.r > 0.65 && p.b > 0.65 ? 0.28 : 0.42);
    }
    this.writeBuffers();
  }

  private writeBuffers(): void {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      const offset = i * 3;
      this.positions[offset] = p.x;
      this.positions[offset + 1] = p.y;
      this.positions[offset + 2] = p.z;
      this.colors[offset] = p.r;
      this.colors[offset + 1] = p.g;
      this.colors[offset + 2] = p.b;
      this.sizes[i] = p.size;
      this.alphas[i] = p.age < p.lifetime ? p.alpha : 0;
    }
    this.positionAttribute.needsUpdate = true;
    this.colorAttribute.needsUpdate = true;
    this.sizeAttribute.needsUpdate = true;
    this.alphaAttribute.needsUpdate = true;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.emitAccumulator.clear();
  }
}
