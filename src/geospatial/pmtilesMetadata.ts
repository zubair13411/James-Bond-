/**
 * JAMES BOND — PMTiles Metadata Inspector & Dynamic Layer Builder (Phase 02.3)
 *
 * Reads actual archive header and TileJSON metadata (`vector_layers`, bounds,
 * min/max zoom, tile format, attribution) rather than assuming hard-coded
 * source-layer names like "england" or "scotland".
 */

import { PMTiles } from 'pmtiles';
import type * as maplibregl from 'maplibre-gl';

export interface InspectedPmtilesMetadata {
  url: string;
  specVersion: number;
  minZoom: number;
  maxZoom: number;
  bounds: [number, number, number, number];
  vectorLayers: string[];
  attribution: string | null;
  tileType: number;
}

export async function inspectPmtilesArchive(url: string): Promise<InspectedPmtilesMetadata | null> {
  try {
    const archive = new PMTiles(url);
    const header = await archive.getHeader();
    const rawMeta = (await archive.getMetadata()) as Record<string, unknown> | null;
    const vectorLayersRaw = Array.isArray(rawMeta?.vector_layers) ? rawMeta.vector_layers : [];
    const vectorLayers = vectorLayersRaw
      .map((entry) =>
        entry && typeof entry === 'object' && 'id' in entry ? String((entry as { id: unknown }).id) : ''
      )
      .filter(Boolean);

    return {
      url,
      specVersion: header.specVersion,
      minZoom: header.minZoom,
      maxZoom: header.maxZoom,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      vectorLayers,
      attribution: typeof rawMeta?.attribution === 'string' ? rawMeta.attribution : null,
      tileType: header.tileType,
    };
  } catch {
    return null;
  }
}

export interface DynamicLayerSpec {
  id: string;
  sourceLayer: string;
  category: 'water' | 'parks' | 'roads' | 'railways' | 'buildings' | 'pois' | 'boundaries' | 'generic';
  layer: maplibregl.LayerSpecification;
}

function findMatchingLayer(available: string[], candidates: string[]): string | null {
  const lowerMap = new Map<string, string>();
  for (const name of available) lowerMap.set(name.toLowerCase(), name);
  for (const cand of candidates) {
    const hit = lowerMap.get(cand.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

/**
 * Generates styled MapLibre layers ONLY for source layers that genuinely exist
 * inside the archive metadata. Never assumes a layer exists.
 */
export function buildDynamicPmtilesLayers(
  sourceId: string,
  meta: InspectedPmtilesMetadata
): DynamicLayerSpec[] {
  const specs: DynamicLayerSpec[] = [];
  const available = meta.vectorLayers;
  if (available.length === 0) return specs;

  const boundaryLayer = findMatchingLayer(available, ['boundaries', 'boundary', 'admin']);
  if (boundaryLayer) {
    specs.push({
      id: `${sourceId}-boundaries`,
      sourceLayer: boundaryLayer,
      category: 'boundaries',
      layer: {
        id: `${sourceId}-boundaries`,
        type: 'line',
        source: sourceId,
        'source-layer': boundaryLayer,
        paint: { 'line-color': '#C6A667', 'line-width': 1, 'line-opacity': 0.45 },
      },
    });
  }

  const waterLayer = findMatchingLayer(available, ['water_polygons', 'water', 'ocean', 'lakes']);
  if (waterLayer) {
    specs.push({
      id: `${sourceId}-water`,
      sourceLayer: waterLayer,
      category: 'water',
      layer: {
        id: `${sourceId}-water`,
        type: 'fill',
        source: sourceId,
        'source-layer': waterLayer,
        paint: { 'fill-color': '#132433', 'fill-opacity': 0.85 },
      },
    });
  }

  const parkLayer = findMatchingLayer(available, ['land', 'park', 'parks', 'landuse', 'sites']);
  if (parkLayer) {
    specs.push({
      id: `${sourceId}-parks`,
      sourceLayer: parkLayer,
      category: 'parks',
      layer: {
        id: `${sourceId}-parks`,
        type: 'fill',
        source: sourceId,
        'source-layer': parkLayer,
        paint: { 'fill-color': '#1A2D22', 'fill-opacity': 0.72 },
      },
    });
  }

  const roadLayer = findMatchingLayer(available, ['streets', 'roads', 'transportation', 'highway']);
  if (roadLayer) {
    specs.push({
      id: `${sourceId}-roads`,
      sourceLayer: roadLayer,
      category: 'roads',
      layer: {
        id: `${sourceId}-roads`,
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        paint: { 'line-color': '#626975', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 14, 1.8] },
      },
    });
  }

  const railLayer = findMatchingLayer(available, ['railways', 'railway', 'rail']);
  if (railLayer) {
    specs.push({
      id: `${sourceId}-railways`,
      sourceLayer: railLayer,
      category: 'railways',
      layer: {
        id: `${sourceId}-railways`,
        type: 'line',
        source: sourceId,
        'source-layer': railLayer,
        paint: { 'line-color': '#887A61', 'line-width': 1, 'line-dasharray': [2, 2] },
      },
    });
  }

  const buildingLayer = findMatchingLayer(available, ['buildings', 'building']);
  if (buildingLayer) {
    specs.push({
      id: `${sourceId}-buildings`,
      sourceLayer: buildingLayer,
      category: 'buildings',
      layer: {
        id: `${sourceId}-buildings`,
        type: 'fill',
        source: sourceId,
        'source-layer': buildingLayer,
        minzoom: 12,
        paint: { 'fill-color': '#8C8270', 'fill-opacity': 0.78 },
      },
    });
  }

  const poiLayer = findMatchingLayer(available, ['pois', 'poi', 'public_transport', 'place_labels']);
  if (poiLayer) {
    specs.push({
      id: `${sourceId}-pois`,
      sourceLayer: poiLayer,
      category: 'pois',
      layer: {
        id: `${sourceId}-pois`,
        type: 'circle',
        source: sourceId,
        'source-layer': poiLayer,
        minzoom: 11,
        paint: { 'circle-radius': 2.5, 'circle-color': '#DFC389', 'circle-opacity': 0.78 },
      },
    });
  }

  // Generic single-layer fallback when archive uses a custom layer id (e.g. from Tippecanoe)
  if (specs.length === 0) {
    const first = available[0];
    specs.push({
      id: `${sourceId}-generic-lines`,
      sourceLayer: first,
      category: 'generic',
      layer: {
        id: `${sourceId}-generic-lines`,
        type: 'line',
        source: sourceId,
        'source-layer': first,
        paint: { 'line-color': '#7A818D', 'line-width': 1.1 },
      },
    });
  }

  return specs;
}
