/**
 * Connected Geographic Road & Pedestrian Navigation Graph.
 *
 * Builds deterministic node/edge topology from OSM road alignments with:
 *  - Stable node IDs (quantized WGS84 key so cross-chunk vertices stitch identically)
 *  - Stable segment IDs referencing original OSM road IDs
 *  - Same-layer geometric intersection & junction detection (respecting bridge/tunnel/layer)
 *  - Pedestrian vs vehicle traversal flags + oneway directionality
 *  - Spatial hash lookup for nearest road node / segment
 *  - A* shortest path helper reusable by NPC & vehicle navigation
 *  - JSON serialization & deserialization
 */

import type { OsmRoad } from '../shared/types/atlas';
import { distanceToSegmentSq } from './transforms';
import { SpatialHashGrid } from './spatialIndex';

export interface RoadGraphNode {
  id: string;
  lat: number;
  lon: number;
  x: number;
  z: number;
  layer: number;
  isJunction: boolean;
  edgeIds: string[];
  chunkIds: string[];
}

export interface RoadGraphEdge {
  id: string;
  roadId: string;
  osmId: number;
  name: string | null;
  highway: string;
  fromNodeId: string;
  toNodeId: string;
  lengthMeters: number;
  width: number;
  layer: number;
  bridge: boolean;
  tunnel: boolean;
  oneway: 'yes' | 'no' | '-1';
  vehicleAllowed: boolean;
  pedestrianAllowed: boolean;
  cycleAllowed: boolean;
  chunkId: string;
}

export interface SerializedRoadGraph {
  schemaVersion: '1.0.0';
  nodes: RoadGraphNode[];
  edges: RoadGraphEdge[];
}

const PEDESTRIAN_HIGHWAYS = new Set([
  'footway',
  'pedestrian',
  'path',
  'steps',
  'living_street',
  'bridleway',
  'corridor',
  'residential',
  'unclassified',
  'service',
  'tertiary',
  'secondary',
  'primary',
  'track',
]);

const VEHICLE_HIGHWAYS = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'service',
  'living_street',
  'primary_link',
  'secondary_link',
  'tertiary_link',
  'trunk_link',
  'motorway_link',
]);

const CYCLE_HIGHWAYS = new Set([
  'cycleway',
  'path',
  'living_street',
  'residential',
  'unclassified',
  'service',
  'tertiary',
  'secondary',
  'primary',
]);

export function makeStableNodeId(lat: number, lon: number, layer = 0): string {
  // 1e-6 deg ≈ 0.11m latitude — stitches exact shared OSM nodes across chunks cleanly
  const qLat = Math.round(lat * 1e6);
  const qLon = Math.round(lon * 1e6);
  return `n_${qLat}_${qLon}_L${layer}`;
}

export function segmentIntersection2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): { t: number; u: number; x: number; z: number } | null {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const qpX = cx - ax;
  const qpZ = cz - az;
  const t = (qpX * sZ - qpZ * sX) / denom;
  const u = (qpX * rZ - qpZ * rX) / denom;
  if (t <= 0.01 || t >= 0.99 || u <= 0.01 || u >= 0.99) return null;
  return { t, u, x: ax + t * rX, z: az + t * rZ };
}

export class RoadNavigationGraph {
  private readonly nodes = new Map<string, RoadGraphNode>();
  private readonly edges = new Map<string, RoadGraphEdge>();
  private readonly nodeGrid = new SpatialHashGrid<RoadGraphNode>(40);
  private readonly edgeGrid = new SpatialHashGrid<RoadGraphEdge>(40);

  public get nodeCount(): number {
    return this.nodes.size;
  }

  public get edgeCount(): number {
    return this.edges.size;
  }

  public getNode(id: string): RoadGraphNode | undefined {
    return this.nodes.get(id);
  }

  public getEdge(id: string): RoadGraphEdge | undefined {
    return this.edges.get(id);
  }

  public getAllNodes(): RoadGraphNode[] {
    return Array.from(this.nodes.values());
  }

  public getAllEdges(): RoadGraphEdge[] {
    return Array.from(this.edges.values());
  }

  public getJunctionNodes(): RoadGraphNode[] {
    return this.getAllNodes().filter((n) => n.isJunction);
  }

  private getOrCreateNode(
    lat: number,
    lon: number,
    x: number,
    z: number,
    layer: number,
    chunkId: string
  ): RoadGraphNode {
    const id = makeStableNodeId(lat, lon, layer);
    let node = this.nodes.get(id);
    if (!node) {
      node = {
        id,
        lat,
        lon,
        x,
        z,
        layer,
        isJunction: false,
        edgeIds: [],
        chunkIds: [chunkId],
      };
      this.nodes.set(id, node);
      this.nodeGrid.insert(node, { minX: x - 1, minZ: z - 1, maxX: x + 1, maxZ: z + 1 });
    } else if (!node.chunkIds.includes(chunkId)) {
      node.chunkIds.push(chunkId);
    }
    return node;
  }

  private addEdge(edge: RoadGraphEdge, a: RoadGraphNode, b: RoadGraphNode): void {
    if (this.edges.has(edge.id)) return;
    this.edges.set(edge.id, edge);
    a.edgeIds.push(edge.id);
    b.edgeIds.push(edge.id);
    a.isJunction = a.edgeIds.length >= 3;
    b.isJunction = b.edgeIds.length >= 3;
    this.edgeGrid.insert(edge, {
      minX: Math.min(a.x, b.x) - edge.width * 0.5,
      minZ: Math.min(a.z, b.z) - edge.width * 0.5,
      maxX: Math.max(a.x, b.x) + edge.width * 0.5,
      maxZ: Math.max(a.z, b.z) + edge.width * 0.5,
    });
  }

  /**
   * Adds roads from a chunk into the connected navigation graph, stitching shared
   * vertices and splitting same-layer interior geometric intersections cleanly.
   */
  public addRoads(roads: OsmRoad[], chunkId: string): { nodesAdded: number; edgesAdded: number; junctions: number } {
    const startNodes = this.nodes.size;
    const startEdges = this.edges.size;

    interface PendingSeg {
      road: OsmRoad;
      segIdx: number;
      aLat: number;
      aLon: number;
      ax: number;
      az: number;
      bLat: number;
      bLon: number;
      bx: number;
      bz: number;
      layer: number;
      splits: Array<{ t: number; lat: number; lon: number; x: number; z: number }>;
    }

    const pending: PendingSeg[] = [];
    const seenEdgePrefix = new Set<string>();

    for (const road of roads) {
      if (!road.points || road.points.length < 2 || road.coordinates.length < 2) continue;
      const n = Math.min(road.points.length, road.coordinates.length);
      const layer = road.layer ?? (road.bridge ? 1 : road.tunnel ? -1 : 0);
      for (let i = 0; i < n - 1; i++) {
        const [aLon, aLat] = road.coordinates[i];
        const [bLon, bLat] = road.coordinates[i + 1];
        const [ax, az] = road.points[i];
        const [bx, bz] = road.points[i + 1];
        if (!Number.isFinite(ax) || !Number.isFinite(az) || !Number.isFinite(bx) || !Number.isFinite(bz)) {
          continue;
        }
        if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
        const prefix = `${road.osmId}_${i}`;
        if (seenEdgePrefix.has(prefix)) continue;
        seenEdgePrefix.add(prefix);
        pending.push({
          road,
          segIdx: i,
          aLat,
          aLon,
          ax,
          az,
          bLat,
          bLon,
          bx,
          bz,
          layer,
          splits: [],
        });
      }
    }

    // Detect same-layer geometric crossings (ignore bridges over tunnels/roads on different layers)
    const segGrid = new SpatialHashGrid<PendingSeg>(32);
    for (const seg of pending) {
      segGrid.insert(seg, {
        minX: Math.min(seg.ax, seg.bx),
        minZ: Math.min(seg.az, seg.bz),
        maxX: Math.max(seg.ax, seg.bx),
        maxZ: Math.max(seg.az, seg.bz),
      });
    }

    for (let i = 0; i < pending.length; i++) {
      const s1 = pending[i];
      const nearby = segGrid.queryBounds({
        minX: Math.min(s1.ax, s1.bx),
        minZ: Math.min(s1.az, s1.bz),
        maxX: Math.max(s1.ax, s1.bx),
        maxZ: Math.max(s1.az, s1.bz),
      });
      for (const s2 of nearby) {
        if (s1 === s2 || s1.road.osmId >= s2.road.osmId) continue;
        if (s1.layer !== s2.layer) continue;
        const hit = segmentIntersection2D(s1.ax, s1.az, s1.bx, s1.bz, s2.ax, s2.az, s2.bx, s2.bz);
        if (!hit) continue;
        const lat = s1.aLat + (s1.bLat - s1.aLat) * hit.t;
        const lon = s1.aLon + (s1.bLon - s1.aLon) * hit.t;
        s1.splits.push({ t: hit.t, lat, lon, x: hit.x, z: hit.z });
        s2.splits.push({ t: hit.u, lat, lon, x: hit.x, z: hit.z });
      }
    }

    // Materialize nodes and split edges
    for (const seg of pending) {
      const road = seg.road;
      const ordered = [
        { t: 0, lat: seg.aLat, lon: seg.aLon, x: seg.ax, z: seg.az },
        ...seg.splits.sort((p, q) => p.t - q.t),
        { t: 1, lat: seg.bLat, lon: seg.bLon, x: seg.bx, z: seg.bz },
      ];

      const oneway: RoadGraphEdge['oneway'] = road.oneway ?? 'no';
      const vehicleAllowed = VEHICLE_HIGHWAYS.has(road.highway);
      const pedestrianAllowed = road.isPedestrian || PEDESTRIAN_HIGHWAYS.has(road.highway);
      const cycleAllowed = road.isCycleway || CYCLE_HIGHWAYS.has(road.highway);

      for (let k = 0; k < ordered.length - 1; k++) {
        const pA = ordered[k];
        const pB = ordered[k + 1];
        const len = Math.hypot(pB.x - pA.x, pB.z - pA.z);
        if (len < 0.05) continue;

        const nA = this.getOrCreateNode(pA.lat, pA.lon, pA.x, pA.z, seg.layer, chunkId);
        const nB = this.getOrCreateNode(pB.lat, pB.lon, pB.x, pB.z, seg.layer, chunkId);
        if (nA.id === nB.id) continue;

        const edgeId = `e_${road.osmId}_${seg.segIdx}_${k}`;
        this.addEdge(
          {
            id: edgeId,
            roadId: road.sourceRoadId ?? road.id,
            osmId: road.osmId,
            name: road.name,
            highway: road.highway,
            fromNodeId: nA.id,
            toNodeId: nB.id,
            lengthMeters: Number(len.toFixed(2)),
            width: road.width,
            layer: seg.layer,
            bridge: Boolean(road.bridge),
            tunnel: Boolean(road.tunnel),
            oneway,
            vehicleAllowed,
            pedestrianAllowed,
            cycleAllowed,
            chunkId,
          },
          nA,
          nB
        );
      }
    }

    return {
      nodesAdded: this.nodes.size - startNodes,
      edgesAdded: this.edges.size - startEdges,
      junctions: this.getJunctionNodes().length,
    };
  }

  public removeChunk(chunkId: string): void {
    const toDeleteEdges: string[] = [];
    for (const [id, edge] of this.edges.entries()) {
      if (edge.chunkId === chunkId) toDeleteEdges.push(id);
    }
    for (const edgeId of toDeleteEdges) {
      const edge = this.edges.get(edgeId);
      if (!edge) continue;
      this.edgeGrid.remove(edge);
      this.edges.delete(edgeId);
      for (const nid of [edge.fromNodeId, edge.toNodeId]) {
        const node = this.nodes.get(nid);
        if (!node) continue;
        node.edgeIds = node.edgeIds.filter((e) => e !== edgeId);
        node.isJunction = node.edgeIds.length >= 3;
        node.chunkIds = node.chunkIds.filter((c) => c !== chunkId);
        if (node.edgeIds.length === 0) {
          this.nodeGrid.remove(node);
          this.nodes.delete(nid);
        }
      }
    }
  }

  public findNearestNode(
    x: number,
    z: number,
    maxRadius = 40,
    mode: 'pedestrian' | 'vehicle' | 'any' = 'any'
  ): { node: RoadGraphNode; distance: number } | null {
    const cands = this.nodeGrid.queryRadius(x, z, maxRadius);
    let best: { node: RoadGraphNode; distance: number } | null = null;
    for (const node of cands) {
      if (mode !== 'any') {
        const hasCompatible = node.edgeIds.some((eid) => {
          const e = this.edges.get(eid);
          if (!e) return false;
          return mode === 'pedestrian' ? e.pedestrianAllowed : e.vehicleAllowed;
        });
        if (!hasCompatible) continue;
      }
      const d = Math.hypot(node.x - x, node.z - z);
      if (d <= maxRadius && (!best || d < best.distance)) {
        best = { node, distance: d };
      }
    }
    return best;
  }

  public findNearestEdge(
    x: number,
    z: number,
    maxRadius = 30
  ): { edge: RoadGraphEdge; distance: number } | null {
    const cands = this.edgeGrid.queryRadius(x, z, maxRadius);
    let best: { edge: RoadGraphEdge; distance: number } | null = null;
    for (const edge of cands) {
      const a = this.nodes.get(edge.fromNodeId);
      const b = this.nodes.get(edge.toNodeId);
      if (!a || !b) continue;
      const d = Math.sqrt(distanceToSegmentSq(x, z, a.x, a.z, b.x, b.z));
      if (d <= maxRadius && (!best || d < best.distance)) {
        best = { edge, distance: d };
      }
    }
    return best;
  }

  /**
   * A* pathfinding across the road graph respecting oneway directionality for vehicles.
   */
  public findPath(
    startNodeId: string,
    goalNodeId: string,
    mode: 'pedestrian' | 'vehicle' = 'pedestrian'
  ): { nodeIds: string[]; distanceMeters: number } | null {
    const start = this.nodes.get(startNodeId);
    const goal = this.nodes.get(goalNodeId);
    if (!start || !goal) return null;
    if (startNodeId === goalNodeId) return { nodeIds: [startNodeId], distanceMeters: 0 };

    const gScore = new Map<string, number>([[startNodeId, 0]]);
    const fScore = new Map<string, number>([
      [startNodeId, Math.hypot(goal.x - start.x, goal.z - start.z)],
    ]);
    const cameFrom = new Map<string, string>();
    const open = new Set<string>([startNodeId]);
    const closed = new Set<string>();

    while (open.size > 0) {
      let current = '';
      let bestF = Infinity;
      for (const nid of open) {
        const f = fScore.get(nid) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = nid;
        }
      }
      if (!current) break;
      if (current === goalNodeId) {
        const nodeIds: string[] = [current];
        while (cameFrom.has(current)) {
          current = cameFrom.get(current)!;
          nodeIds.push(current);
        }
        nodeIds.reverse();
        return { nodeIds, distanceMeters: Number((gScore.get(goalNodeId) ?? 0).toFixed(2)) };
      }

      open.delete(current);
      closed.add(current);
      const currNode = this.nodes.get(current)!;

      for (const eid of currNode.edgeIds) {
        const edge = this.edges.get(eid);
        if (!edge) continue;
        if (mode === 'pedestrian' && !edge.pedestrianAllowed) continue;
        if (mode === 'vehicle' && !edge.vehicleAllowed) continue;

        let neighborId: string | null = null;
        if (edge.fromNodeId === current) {
          if (mode === 'vehicle' && edge.oneway === '-1') continue;
          neighborId = edge.toNodeId;
        } else if (edge.toNodeId === current) {
          if (mode === 'vehicle' && edge.oneway === 'yes') continue;
          neighborId = edge.fromNodeId;
        }
        if (!neighborId || closed.has(neighborId)) continue;
        const neighbor = this.nodes.get(neighborId);
        if (!neighbor) continue;

        const tentativeG = (gScore.get(current) ?? Infinity) + edge.lengthMeters;
        if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
          cameFrom.set(neighborId, current);
          gScore.set(neighborId, tentativeG);
          fScore.set(neighborId, tentativeG + Math.hypot(goal.x - neighbor.x, goal.z - neighbor.z));
          open.add(neighborId);
        }
      }
    }

    return null;
  }

  public clear(): void {
    this.nodes.clear();
    this.edges.clear();
    this.nodeGrid.clear();
    this.edgeGrid.clear();
  }

  public serialize(): SerializedRoadGraph {
    return {
      schemaVersion: '1.0.0',
      nodes: this.getAllNodes(),
      edges: this.getAllEdges(),
    };
  }

  public static deserialize(raw: SerializedRoadGraph): RoadNavigationGraph {
    const graph = new RoadNavigationGraph();
    for (const node of raw.nodes) {
      const cloned: RoadGraphNode = {
        ...node,
        edgeIds: [],
        chunkIds: [...node.chunkIds],
      };
      graph.nodes.set(cloned.id, cloned);
      graph.nodeGrid.insert(cloned, {
        minX: cloned.x - 1,
        minZ: cloned.z - 1,
        maxX: cloned.x + 1,
        maxZ: cloned.z + 1,
      });
    }
    for (const edge of raw.edges) {
      const a = graph.nodes.get(edge.fromNodeId);
      const b = graph.nodes.get(edge.toNodeId);
      if (a && b) {
        graph.addEdge({ ...edge }, a, b);
      }
    }
    return graph;
  }
}
