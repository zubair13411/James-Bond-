/**
 * Lightweight 2D Spatial Hash Grid for O(1) average-case lookup of buildings,
 * road segments, POIs, and streaming queries without full-world scans per frame.
 */

export interface SpatialBounds2D {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export class SpatialHashGrid<T> {
  private readonly cellSize: number;
  private readonly cells = new Map<string, T[]>();
  private readonly itemCells = new Map<T, string[]>();

  constructor(cellSize = 32) {
    this.cellSize = Math.max(4, cellSize);
  }

  private key(cx: number, cz: number): string {
    return `${cx}:${cz}`;
  }

  public insert(item: T, bounds: SpatialBounds2D): void {
    const minCx = Math.floor(bounds.minX / this.cellSize);
    const maxCx = Math.floor(bounds.maxX / this.cellSize);
    const minCz = Math.floor(bounds.minZ / this.cellSize);
    const maxCz = Math.floor(bounds.maxZ / this.cellSize);
    const keys: string[] = [];

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = this.key(cx, cz);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(item);
        keys.push(k);
      }
    }
    this.itemCells.set(item, keys);
  }

  public remove(item: T): void {
    const keys = this.itemCells.get(item);
    if (!keys) return;
    for (const k of keys) {
      const list = this.cells.get(k);
      if (!list) continue;
      const idx = list.indexOf(item);
      if (idx !== -1) list.splice(idx, 1);
      if (list.length === 0) this.cells.delete(k);
    }
    this.itemCells.delete(item);
  }

  public queryRadius(x: number, z: number, radius: number): T[] {
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);
    const seen = new Set<T>();
    const out: T[] = [];

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const item of list) {
          if (!seen.has(item)) {
            seen.add(item);
            out.push(item);
          }
        }
      }
    }
    return out;
  }

  public queryBounds(bounds: SpatialBounds2D): T[] {
    const minCx = Math.floor(bounds.minX / this.cellSize);
    const maxCx = Math.floor(bounds.maxX / this.cellSize);
    const minCz = Math.floor(bounds.minZ / this.cellSize);
    const maxCz = Math.floor(bounds.maxZ / this.cellSize);
    const seen = new Set<T>();
    const out: T[] = [];

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const item of list) {
          if (!seen.has(item)) {
            seen.add(item);
            out.push(item);
          }
        }
      }
    }
    return out;
  }

  public clear(): void {
    this.cells.clear();
    this.itemCells.clear();
  }

  public get size(): number {
    return this.itemCells.size;
  }

  public get cellCount(): number {
    return this.cells.size;
  }
}

export function polygonBounds2D(pts: Array<[number, number]>, pad = 0): SpatialBounds2D {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX: minX - pad,
    minZ: minZ - pad,
    maxX: maxX + pad,
    maxZ: maxZ + pad,
  };
}
