/**
 * Authoritative Player-Centered World Chunk Streaming State Machine.
 *
 * Pure TypeScript (no Three.js / DOM dependencies) so every state transition,
 * retry limit, queue bound, platform budget, prediction priority, and safe
 * unload lifecycle is deterministically unit-testable.
 */

import type { StreamChunkState, WorldChunkData } from '../shared/types/atlas';
import { latLonToLocal } from './transforms';

export type StreamingPlatform = 'windows' | 'browser';

export interface StreamingBudget {
  platform: StreamingPlatform;
  loadRadiusMeters: number;
  unloadRadiusMeters: number;
  maxActiveChunks: number;
  maxConcurrentLoads: number;
  maxQueueSize: number;
  maxRetries: number;
  predictionSeconds: number;
}

export function getPlatformStreamingBudget(
  platform: StreamingPlatform,
  viewDistanceMeters = 600
): StreamingBudget {
  const scaled = Math.max(240, Math.min(850, viewDistanceMeters));
  if (platform === 'windows') {
    return {
      platform,
      loadRadiusMeters: Math.max(480, scaled * 1.15),
      unloadRadiusMeters: Math.max(760, scaled * 1.55),
      maxActiveChunks: 9,
      maxConcurrentLoads: 4,
      maxQueueSize: 16,
      maxRetries: 3,
      predictionSeconds: 2.5,
    };
  }
  return {
    platform,
    loadRadiusMeters: Math.max(320, scaled * 0.72),
    unloadRadiusMeters: Math.max(520, scaled * 1.12),
    maxActiveChunks: 4,
    maxConcurrentLoads: 2,
    maxQueueSize: 8,
    maxRetries: 2,
    predictionSeconds: 1.5,
  };
}

export interface ChunkStreamRecord {
  chunkId: string;
  state: StreamChunkState;
  attempts: number;
  lastError: string | null;
  lastDistanceMeters: number;
  lastLoadMs: number | null;
}

export interface StreamUpdateHooks {
  loadChunkAsync: (chunkId: string, signal: AbortSignal) => Promise<WorldChunkData | null>;
  onChunkLoaded: (chunk: WorldChunkData) => void;
  onChunkUnload: (chunkId: string) => void;
  onActiveChunkChanged?: (chunkId: string) => void;
  onStateChange?: (chunkId: string, state: StreamChunkState) => void;
}

export function distanceToChunkBoundsMeters(
  lat: number,
  lon: number,
  bounds: WorldChunkData['bounds']
): number {
  const clampedLat = Math.max(bounds.south, Math.min(bounds.north, lat));
  const clampedLon = Math.max(bounds.west, Math.min(bounds.east, lon));
  const local = latLonToLocal(lat, lon, clampedLat, clampedLon);
  return Math.hypot(local.x, local.z);
}

export function containsLatLon(
  lat: number,
  lon: number,
  bounds: WorldChunkData['bounds']
): boolean {
  return lat >= bounds.south && lat <= bounds.north && lon >= bounds.west && lon <= bounds.east;
}

export class ChunkStreamManager {
  private readonly records = new Map<string, ChunkStreamRecord>();
  private readonly inFlightControllers = new Map<string, AbortController>();
  private readonly queue: Array<{ chunkId: string; priority: number }> = [];
  private catalog = new Map<string, WorldChunkData>();
  private activeChunkId: string | null = null;
  private budget: StreamingBudget;
  private readonly hooks: StreamUpdateHooks;

  constructor(budget: StreamingBudget, hooks: StreamUpdateHooks) {
    this.budget = budget;
    this.hooks = hooks;
  }

  public setBudget(budget: StreamingBudget): void {
    this.budget = budget;
  }

  public getBudget(): StreamingBudget {
    return this.budget;
  }

  public setCatalog(chunks: WorldChunkData[]): void {
    this.catalog.clear();
    for (const c of chunks) {
      this.catalog.set(c.chunkId, c);
      if (!this.records.has(c.chunkId)) {
        this.records.set(c.chunkId, {
          chunkId: c.chunkId,
          state: 'UNLOADED',
          attempts: 0,
          lastError: null,
          lastDistanceMeters: Infinity,
          lastLoadMs: null,
        });
      }
    }
  }

  public getState(chunkId: string): StreamChunkState {
    return this.records.get(chunkId)?.state ?? 'UNLOADED';
  }

  public getAllStates(): Record<string, StreamChunkState> {
    const out: Record<string, StreamChunkState> = {};
    for (const [id, rec] of this.records.entries()) {
      out[id] = rec.state;
    }
    return out;
  }

  public getActiveChunkId(): string | null {
    return this.activeChunkId;
  }

  public getLoadedChunkIds(): string[] {
    const out: string[] = [];
    for (const [id, rec] of this.records.entries()) {
      if (rec.state === 'LOADED' || rec.state === 'ACTIVE') out.push(id);
    }
    return out;
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getMetrics() {
    let loaded = 0;
    let loading = 0;
    let failed = 0;
    let queued = 0;
    for (const rec of this.records.values()) {
      if (rec.state === 'LOADED' || rec.state === 'ACTIVE') loaded++;
      else if (rec.state === 'LOADING') loading++;
      else if (rec.state === 'FAILED') failed++;
      else if (rec.state === 'QUEUED') queued++;
    }
    return {
      activeChunkId: this.activeChunkId,
      loadedCount: loaded,
      loadingCount: loading,
      queuedCount: queued,
      failedCount: failed,
      maxActiveChunks: this.budget.maxActiveChunks,
    };
  }

  private setState(chunkId: string, state: StreamChunkState, error?: string | null): ChunkStreamRecord {
    let rec = this.records.get(chunkId);
    if (!rec) {
      rec = {
        chunkId,
        state: 'UNLOADED',
        attempts: 0,
        lastError: null,
        lastDistanceMeters: Infinity,
        lastLoadMs: null,
      };
      this.records.set(chunkId, rec);
    }
    if (rec.state !== state) {
      rec.state = state;
      this.hooks.onStateChange?.(chunkId, state);
    }
    if (error !== undefined) rec.lastError = error;
    return rec;
  }

  /**
   * Synchronously mark a primary or preloaded chunk as ACTIVE/LOADED (e.g. initial spawn).
   */
  public markLoaded(chunkId: string, asActive = false): void {
    const prevActive = this.activeChunkId;
    if (asActive) {
      if (prevActive && prevActive !== chunkId) {
        const prevRec = this.records.get(prevActive);
        if (prevRec && prevRec.state === 'ACTIVE') {
          this.setState(prevActive, 'LOADED');
        }
      }
      this.activeChunkId = chunkId;
      this.setState(chunkId, 'ACTIVE', null);
    } else {
      this.setState(chunkId, 'LOADED', null);
    }
  }

  public resetFailed(chunkId: string): void {
    const rec = this.records.get(chunkId);
    if (rec && rec.state === 'FAILED') {
      rec.attempts = 0;
      this.setState(chunkId, 'UNLOADED', null);
    }
  }

  /**
   * Evaluates player world location + velocity prediction to discover nearby chunks,
   * hand off `activeChunkId` seamlessly on boundary crossing, prioritize queued loads,
   * and safely unload distant chunks.
   */
  public update(
    playerLat: number,
    playerLon: number,
    velNorthMps = 0,
    velEastMps = 0
  ): { unloadedIds: string[]; queuedIds: string[]; activeChangedTo: string | null } {
    const unloadedIds: string[] = [];
    const queuedIds: string[] = [];
    let activeChangedTo: string | null = null;

    // Predict slightly ahead along movement direction for proactive loading
    const predLat = playerLat + (velNorthMps * this.budget.predictionSeconds) / 111320;
    const predLon =
      playerLon +
      (velEastMps * this.budget.predictionSeconds) /
        Math.max(1, 111320 * Math.cos((playerLat * Math.PI) / 180));

    // 1. Update distances and detect which loaded chunk currently contains the player
    let containingLoadedId: string | null = null;
    let nearestContainingDist = Infinity;

    for (const chunk of this.catalog.values()) {
      const dist = distanceToChunkBoundsMeters(playerLat, playerLon, chunk.bounds);
      const predDist = distanceToChunkBoundsMeters(predLat, predLon, chunk.bounds);
      const effectiveDist = Math.min(dist, predDist);
      const rec = this.records.get(chunk.chunkId);
      if (rec) rec.lastDistanceMeters = dist;

      const state = rec?.state ?? 'UNLOADED';
      if (
        (state === 'LOADED' || state === 'ACTIVE') &&
        containsLatLon(playerLat, playerLon, chunk.bounds)
      ) {
        const cLat = (chunk.bounds.south + chunk.bounds.north) * 0.5;
        const cLon = (chunk.bounds.west + chunk.bounds.east) * 0.5;
        const local = latLonToLocal(playerLat, playerLon, cLat, cLon);
        const centerDist = Math.hypot(local.x, local.z);
        if (centerDist < nearestContainingDist) {
          nearestContainingDist = centerDist;
          containingLoadedId = chunk.chunkId;
        }
      }

      // 2. Enqueue unloaded nearby chunks inside loadRadius (bounded queue + retry limit)
      if (
        effectiveDist <= this.budget.loadRadiusMeters &&
        (state === 'UNLOADED' || (state === 'FAILED' && (rec?.attempts ?? 0) < this.budget.maxRetries))
      ) {
        if (!this.queue.some((q) => q.chunkId === chunk.chunkId) && this.queue.length < this.budget.maxQueueSize) {
          this.queue.push({ chunkId: chunk.chunkId, priority: effectiveDist });
          this.setState(chunk.chunkId, 'QUEUED');
          queuedIds.push(chunk.chunkId);
        }
      }

      // 3. Cancel in-flight loads if player moved beyond unload radius
      if (dist > this.budget.unloadRadiusMeters && state === 'LOADING') {
        const ctrl = this.inFlightControllers.get(chunk.chunkId);
        if (ctrl) {
          ctrl.abort();
          this.inFlightControllers.delete(chunk.chunkId);
        }
        this.setState(chunk.chunkId, 'UNLOADED');
      }

      // 4. Unload distant non-active chunks beyond unloadRadius
      if (
        dist > this.budget.unloadRadiusMeters &&
        state === 'LOADED' &&
        chunk.chunkId !== this.activeChunkId
      ) {
        this.setState(chunk.chunkId, 'UNLOADING');
        this.hooks.onChunkUnload(chunk.chunkId);
        this.setState(chunk.chunkId, 'UNLOADED');
        unloadedIds.push(chunk.chunkId);
      }
    }

    // 5. Active chunk seamless handoff when player walks inside another loaded chunk
    if (containingLoadedId && containingLoadedId !== this.activeChunkId) {
      if (this.activeChunkId) {
        const oldRec = this.records.get(this.activeChunkId);
        if (oldRec && oldRec.state === 'ACTIVE') {
          this.setState(this.activeChunkId, 'LOADED');
        }
      }
      this.activeChunkId = containingLoadedId;
      this.setState(containingLoadedId, 'ACTIVE');
      activeChangedTo = containingLoadedId;
      this.hooks.onActiveChunkChanged?.(containingLoadedId);
    }

    // 6. Enforce maxActiveChunks budget by unloading farthest non-active LOADED chunk(s)
    const loadedNow = this.getLoadedChunkIds()
      .filter((id) => id !== this.activeChunkId)
      .sort((a, b) => (this.records.get(b)?.lastDistanceMeters ?? 0) - (this.records.get(a)?.lastDistanceMeters ?? 0));
    while (loadedNow.length + (this.activeChunkId ? 1 : 0) > this.budget.maxActiveChunks && loadedNow.length > 0) {
      const victim = loadedNow.shift()!;
      this.setState(victim, 'UNLOADING');
      this.hooks.onChunkUnload(victim);
      this.setState(victim, 'UNLOADED');
      unloadedIds.push(victim);
    }

    // 7. Drain bounded async load queue by proximity priority
    this.queue.sort((a, b) => a.priority - b.priority);
    this.pumpQueue();

    return { unloadedIds, queuedIds, activeChangedTo };
  }

  private pumpQueue(): void {
    while (this.inFlightControllers.size < this.budget.maxConcurrentLoads && this.queue.length > 0) {
      const next = this.queue.shift()!;
      const rec = this.records.get(next.chunkId);
      if (!rec || (rec.state !== 'QUEUED' && rec.state !== 'UNLOADED')) continue;
      if (rec.attempts >= this.budget.maxRetries) {
        this.setState(next.chunkId, 'FAILED', 'Max retries exceeded');
        continue;
      }

      rec.attempts += 1;
      const ctrl = new AbortController();
      this.inFlightControllers.set(next.chunkId, ctrl);
      this.setState(next.chunkId, 'LOADING');
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

      this.hooks
        .loadChunkAsync(next.chunkId, ctrl.signal)
        .then((loaded) => {
          if (ctrl.signal.aborted) return;
          this.inFlightControllers.delete(next.chunkId);
          const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (loaded) {
            rec.lastLoadMs = Number((t1 - t0).toFixed(2));
            this.hooks.onChunkLoaded(loaded);
            this.setState(next.chunkId, 'LOADED', null);
          } else {
            this.setState(next.chunkId, 'FAILED', 'Chunk data unavailable');
          }
          this.pumpQueue();
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return;
          this.inFlightControllers.delete(next.chunkId);
          const msg = err instanceof Error ? err.message : String(err);
          this.setState(next.chunkId, 'FAILED', msg);
          this.pumpQueue();
        });
    }
  }

  public cancelAll(): void {
    this.queue.length = 0;
    for (const ctrl of this.inFlightControllers.values()) {
      ctrl.abort();
    }
    this.inFlightControllers.clear();
  }

  public reset(): void {
    this.cancelAll();
    this.activeChunkId = null;
    for (const rec of this.records.values()) {
      rec.state = 'UNLOADED';
      rec.attempts = 0;
      rec.lastError = null;
      rec.lastDistanceMeters = Infinity;
      rec.lastLoadMs = null;
    }
  }
}
