import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { X, Search, Bookmark, Navigation, Layers } from 'lucide-react';
import type { MapBookmark, RegionId, StreamChunkState } from '../../shared/types/atlas';
import type { WorldSectorLocation } from '../../geospatial/worldDataProvider';
import { ALL_CHUNKS_LIST, UK_SETTLEMENTS, WORLD_MANIFEST } from '../../geospatial/worldRegistry';
import { buildRegionAvailabilityTree } from '../../geospatial/regionAvailability';
import { fetchPublishedWorldManifest } from '../../backend/api/cloudSaveClient';
import { buildDynamicPmtilesLayers, inspectPmtilesArchive } from '../../geospatial/pmtilesMetadata';
import { DATA_MODE_LABELS, GAME_BRAND } from '../../shared/constants/brand';

let pmtilesProtocolRegistered = false;
function ensurePmtilesProtocolOnce(): void {
  if (pmtilesProtocolRegistered) return;
  try {
    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    pmtilesProtocolRegistered = true;
  } catch {
    // Already registered in hot-reload or duplicate module context
  }
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface WorldMapPanelProps {
  activeChunkId: string;
  playerLat: number;
  playerLon: number;
  loadedChunkIds?: string[];
  streamStates?: Record<string, StreamChunkState>;
  bookmarks: MapBookmark[];
  onAddBookmark: (b: MapBookmark) => void;
  onDeployChunk: (chunkId: string) => void;
  onDeploySettlement: (settlement: WorldSectorLocation) => void;
  onClose: () => void;
}

const ENGLAND_OUTLINE: Array<[number, number]> = [
  [-5.71, 50.06], [-3.54, 50.22], [-1.95, 50.65], [-0.14, 50.82], [1.41, 51.14],
  [1.76, 52.47], [0.55, 52.95], [0.12, 53.57], [-0.62, 54.48], [-1.42, 55.02],
  [-2.01, 55.77], [-2.55, 55.41], [-3.05, 55.0], [-3.56, 54.5], [-3.02, 53.4],
  [-2.9, 52.5], [-2.68, 51.62], [-3.0, 51.35], [-4.22, 51.05], [-5.71, 50.06],
];

const SCOTLAND_OUTLINE: Array<[number, number]> = [
  [-3.05, 55.0], [-2.55, 55.41], [-2.01, 55.77], [-3.18, 55.97], [-2.8, 56.34],
  [-2.08, 57.15], [-1.79, 57.5], [-3.08, 57.7], [-3.95, 57.9], [-3.1, 58.64],
  [-5.02, 58.62], [-5.72, 57.5], [-5.64, 56.45], [-4.76, 55.95], [-5.08, 55.04],
  [-3.05, 55.0],
];

interface SimpleFeature {
  type: 'Feature';
  properties: Record<string, string | number | boolean | null>;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: Array<[number, number]> }
    | { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
}

function pointInsideOutline(lon: number, lat: number, outline: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i];
    const [xj, yj] = outline[j];
    const crosses = (yi > lat) !== (yj > lat) &&
      lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-9) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function resolveMapRegion(lon: number, lat: number): RegionId | null {
  if (pointInsideOutline(lon, lat, SCOTLAND_OUTLINE)) return 'scotland';
  if (pointInsideOutline(lon, lat, ENGLAND_OUTLINE)) return 'england';
  return null;
}

function buildChunkGeoJson() {
  const buildings: SimpleFeature[] = [];
  const roads: SimpleFeature[] = [];
  const parks: SimpleFeature[] = [];
  const pois: SimpleFeature[] = [];

  const seenBuildings = new Set<number>();
  const seenRoads = new Set<number>();
  const seenPois = new Set<number>();

  for (const chunk of ALL_CHUNKS_LIST) {
    for (const b of chunk.buildings) {
      if (b.coordinates.length < 3 || seenBuildings.has(b.osmId)) continue;
      seenBuildings.add(b.osmId);
      buildings.push({
        type: 'Feature',
        properties: {
          id: b.id,
          name: b.name ?? `${b.category} building`,
          category: b.category,
          height: b.height,
          enterable: b.enterable ? 'Enterable (procedural)' : 'Exterior only',
          chunkId: chunk.chunkId,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [b.coordinates],
        },
      });
    }
    for (const r of chunk.roads) {
      if (r.coordinates.length < 2 || seenRoads.has(r.osmId)) continue;
      seenRoads.add(r.osmId);
      roads.push({
        type: 'Feature',
        properties: { name: r.name ?? r.highway, highway: r.highway },
        geometry: { type: 'LineString', coordinates: r.coordinates },
      });
    }
    for (const p of chunk.greenAreas) {
      if (p.coordinates.length < 3) continue;
      parks.push({
        type: 'Feature',
        properties: { name: p.name ?? p.kind },
        geometry: { type: 'Polygon', coordinates: [p.coordinates] },
      });
    }
    for (const poi of chunk.pois) {
      if (seenPois.has(poi.osmId)) continue;
      seenPois.add(poi.osmId);
      pois.push({
        type: 'Feature',
        properties: { name: poi.name ?? poi.category, category: poi.category },
        geometry: { type: 'Point', coordinates: [poi.lon, poi.lat] },
      });
    }
  }

  return {
    buildings: { type: 'FeatureCollection' as const, features: buildings },
    roads: { type: 'FeatureCollection' as const, features: roads },
    parks: { type: 'FeatureCollection' as const, features: parks },
    pois: { type: 'FeatureCollection' as const, features: pois },
  };
}

function buildChunkBoundsGeoJson(
  activeChunkId: string,
  loadedChunkIds: string[],
  streamStates: Record<string, StreamChunkState>
) {
  const loadedSet = new Set(loadedChunkIds);
  const features: SimpleFeature[] = ALL_CHUNKS_LIST.map((chunk) => {
    const rawState = streamStates[chunk.chunkId];
    const status =
      chunk.chunkId === activeChunkId || rawState === 'ACTIVE'
        ? 'ACTIVE'
        : loadedSet.has(chunk.chunkId) || rawState === 'LOADED'
          ? 'LOADED'
          : rawState === 'LOADING' || rawState === 'QUEUED'
            ? rawState
            : rawState === 'FAILED'
              ? 'FAILED'
              : 'PLAYABLE';
    const { south, west, north, east } = chunk.bounds;
    return {
      type: 'Feature',
      properties: {
        chunkId: chunk.chunkId,
        name: chunk.displayName,
        status,
        buildings: chunk.counts.buildings,
        roads: chunk.counts.roads,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
          ],
        ],
      },
    };
  });
  return { type: 'FeatureCollection' as const, features };
}

export function WorldMapPanel({
  activeChunkId,
  playerLat,
  playerLon,
  loadedChunkIds = [],
  streamStates = {},
  bookmarks,
  onAddBookmark,
  onDeployChunk,
  onDeploySettlement,
  onClose,
}: WorldMapPanelProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const initialPlayerRef = useRef({ lat: playerLat, lon: playerLon });
  const initialBoundsRef = useRef({ activeChunkId, loadedChunkIds, streamStates });

  const [query, setQuery] = useState('');
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number }>({
    lat: playerLat,
    lon: playerLon,
  });
  const [selectedMapArea, setSelectedMapArea] = useState<WorldSectorLocation | null>(null);
  const [zoomLevel, setZoomLevel] = useState(5.6);
  const [layers, setLayers] = useState({
    settlements: true,
    roads: true,
    buildings: true,
    pois: true,
  });
  const [selectedRegion, setSelectedRegion] = useState<'all' | RegionId>('all');
  const [mapError, setMapError] = useState<string | null>(null);
  const [tileModeLabel, setTileModeLabel] = useState<string>(DATA_MODE_LABELS.sampleOsm);
  const [tileModeDetail, setTileModeDetail] = useState<string>(
    `${ALL_CHUNKS_LIST.length} real OSM districts bundled · Full-country PMTiles not active`
  );
  const [discoveredLayers, setDiscoveredLayers] = useState<string[]>([]);

  const chunkGeo = useMemo(() => buildChunkGeoJson(), []);
  const regionTree = useMemo(() => buildRegionAvailabilityTree(ALL_CHUNKS_LIST), []);
  const countryNodes = useMemo(
    () => regionTree.filter((n) => n.level === 'country'),
    [regionTree]
  );
  const chunkBoundsGeo = useMemo(
    () => buildChunkBoundsGeoJson(activeChunkId, loadedChunkIds, streamStates),
    [activeChunkId, loadedChunkIds, streamStates]
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = UK_SETTLEMENTS.settlements.filter((s) =>
      selectedRegion === 'all' ? true : s.region === selectedRegion
    );
    if (!q) return list.slice(0, 12);
    return list.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 16);
  }, [query, selectedRegion]);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    ensurePmtilesProtocolOnce();
    let cancelled = false;
    let map: maplibregl.Map | null = null;
    try {
      map = new maplibregl.Map({
        container,
        center: [-2.4, 54.6],
        zoom: 5.2,
        pitch: 24,
        attributionControl: { compact: false },
        style: {
          version: 8,
          sources: {
            'osm-regions': {
              type: 'geojson',
              data: {
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    properties: { name: 'England', status: 'Full Geofabrik source verified · London chunk playable' },
                    geometry: { type: 'Polygon', coordinates: [ENGLAND_OUTLINE] },
                  },
                  {
                    type: 'Feature',
                    properties: { name: 'Scotland', status: 'Full Geofabrik source verified · Edinburgh chunk playable' },
                    geometry: { type: 'Polygon', coordinates: [SCOTLAND_OUTLINE] },
                  },
                ],
              },
            },
            'uk-settlements': {
              type: 'geojson',
              data: {
                type: 'FeatureCollection',
                features: UK_SETTLEMENTS.settlements.map((s) => ({
                  type: 'Feature',
                  properties: { name: s.name, place: s.place, region: s.region },
                  geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
                })),
              },
            },
            'chunk-bounds': {
              type: 'geojson',
              data: buildChunkBoundsGeoJson(
                initialBoundsRef.current.activeChunkId,
                initialBoundsRef.current.loadedChunkIds,
                initialBoundsRef.current.streamStates
              ),
            },
            'atlas-parks': { type: 'geojson', data: chunkGeo.parks },
            'atlas-roads': { type: 'geojson', data: chunkGeo.roads },
            'atlas-buildings': { type: 'geojson', data: chunkGeo.buildings },
            'atlas-pois': { type: 'geojson', data: chunkGeo.pois },
            'player-pos': {
              type: 'geojson',
              data: {
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    properties: { label: 'Player' },
                    geometry: {
                      type: 'Point',
                      coordinates: [initialPlayerRef.current.lon, initialPlayerRef.current.lat],
                    },
                  },
                ],
              },
            },
          },
          layers: [
            {
              id: 'bg',
              type: 'background',
              paint: { 'background-color': '#090C11' },
            },
            {
              id: 'regions-fill',
              type: 'fill',
              source: 'osm-regions',
              paint: {
                'fill-color': ['match', ['get', 'name'], 'England', '#151921', 'Scotland', '#13191D', '#12151C'],
                'fill-opacity': 0.92,
              },
            },
            {
              id: 'regions-outline',
              type: 'line',
              source: 'osm-regions',
              paint: { 'line-color': '#C6A667', 'line-width': 1.2, 'line-opacity': 0.5 },
            },
            {
              id: 'chunk-bounds-fill',
              type: 'fill',
              source: 'chunk-bounds',
              paint: {
                'fill-color': [
                  'match',
                  ['get', 'status'],
                  'ACTIVE', '#C6A667',
                  'LOADED', '#4E8A78',
                  'LOADING', '#8CA7C4',
                  'FAILED', '#A84848',
                  '#5B6573',
                ],
                'fill-opacity': [
                  'match',
                  ['get', 'status'],
                  'ACTIVE', 0.24,
                  'LOADED', 0.16,
                  0.1,
                ],
              },
            },
            {
              id: 'chunk-bounds-outline',
              type: 'line',
              source: 'chunk-bounds',
              paint: {
                'line-color': [
                  'match',
                  ['get', 'status'],
                  'ACTIVE', '#DFC389',
                  'LOADED', '#6EB39E',
                  'LOADING', '#8CA7C4',
                  'FAILED', '#D96B6B',
                  '#7B8491',
                ],
                'line-width': [
                  'match',
                  ['get', 'status'],
                  'ACTIVE', 2.2,
                  'LOADED', 1.6,
                  1.1,
                ],
                'line-opacity': 0.85,
              },
            },
            {
              id: 'parks-fill',
              type: 'fill',
              source: 'atlas-parks',
              paint: { 'fill-color': '#1E3325', 'fill-opacity': 0.9 },
            },
            {
              id: 'roads-line',
              type: 'line',
              source: 'atlas-roads',
              paint: { 'line-color': '#565C66', 'line-width': 1.6 },
            },
            {
              id: 'buildings-3d',
              type: 'fill-extrusion',
              source: 'atlas-buildings',
              paint: {
                'fill-extrusion-color': '#918775',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-opacity': 0.88,
              },
            },
            {
              id: 'pois-circle',
              type: 'circle',
              source: 'atlas-pois',
              paint: {
                'circle-radius': 3.2,
                'circle-color': '#DFC389',
                'circle-opacity': 0.85,
              },
            },
            {
              id: 'settlements-circle',
              type: 'circle',
              source: 'uk-settlements',
              paint: {
                'circle-radius': ['match', ['get', 'place'], 'city', 4.5, 2.5],
                'circle-color': ['match', ['get', 'region'], 'scotland', '#8CA7C4', '#C6A667'],
                'circle-stroke-color': '#08090B',
                'circle-stroke-width': 1,
              },
            },
            {
              id: 'player-marker',
              type: 'circle',
              source: 'player-pos',
              paint: {
                'circle-radius': 6.5,
                'circle-color': '#F1ECE2',
                'circle-stroke-color': '#C6A667',
                'circle-stroke-width': 2.5,
              },
            },
          ],
        },
      });

      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

      // Zero-external-glyph HTML labels for key England & Scotland cities
      const keyCities = [
        'London', 'Edinburgh', 'Glasgow', 'Manchester', 'Birmingham',
        'Leeds', 'Liverpool', 'Bristol', 'Newcastle upon Tyne', 'Aberdeen', 'Dundee', 'Inverness', 'Plymouth',
      ];
      for (const s of UK_SETTLEMENTS.settlements) {
        if (!keyCities.includes(s.name)) continue;
        const el = document.createElement('div');
        el.style.cssText =
          'font-size:11px;font-weight:500;letter-spacing:0.03em;color:#F1ECE2;text-shadow:0 1px 4px rgba(0,0,0,0.95);pointer-events:none;white-space:nowrap;transform:translate(8px,-8px);';
        el.textContent = s.name;
        new maplibregl.Marker({ element: el, anchor: 'left' }).setLngLat([s.lon, s.lat]).addTo(map);
      }

      map.on('mousemove', (e: maplibregl.MapMouseEvent) => {
        setCursorCoords({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      });
      map.on('click', (e: maplibregl.MapMouseEvent) => {
        const lat = Number(e.lngLat.lat.toFixed(5));
        const lon = Number(e.lngLat.lng.toFixed(5));
        const region = resolveMapRegion(lon, lat);
        if (!region) {
          setSelectedMapArea(null);
          return;
        }
        setSelectedMapArea({
          id: `map-${Math.round(lat * 1000)}-${Math.round(lon * 1000)}`,
          name: 'Selected map location',
          region,
          lat,
          lon,
        });
      });

      map.on('zoom', () => {
        if (map) setZoomLevel(Number(map.getZoom().toFixed(1)));
      });

      map.on('click', 'buildings-3d', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat || !map) return;
        const p = (feat.properties ?? {}) as Record<string, unknown>;
        new maplibregl.Popup()
          .setLngLat(e.lngLat)
          .setHTML(
            `<div style="font-size:12px;">
              <div style="color:#DFC389;font-weight:600;">${escapeHtml(p.name ?? 'Building')}</div>
              <div style="color:#CFC7B8;margin-top:3px;">${escapeHtml(p.category)} · ${escapeHtml(p.height)}m</div>
              <div style="color:#8F8A7F;margin-top:2px;">${escapeHtml(p.enterable)}</div>
            </div>`
          )
          .addTo(map);
      });

      map.on('click', 'settlements-circle', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat || !map) return;
        const p = (feat.properties ?? {}) as Record<string, unknown>;
        new maplibregl.Popup()
          .setLngLat(e.lngLat)
          .setHTML(
            `<div style="font-size:12px;">
              <div style="color:#F1ECE2;font-weight:600;">${escapeHtml(p.name)}</div>
              <div style="color:#CFC7B8;margin-top:2px;">${escapeHtml(p.region)} · ${escapeHtml(p.place)}</div>
              <div style="color:#8F8A7F;margin-top:3px;">OSM Settlement Indexed</div>
            </div>`
          )
          .addTo(map);
      });

      map.on('load', async () => {
        const manifest = await fetchPublishedWorldManifest();
        if (cancelled || !map || !manifest) return;
        let attached = 0;
        const foundLayerIds: string[] = [];
        for (const regionKey of ['england', 'scotland'] as const) {
          const entry = manifest.regions[regionKey];
          if (!entry?.pmtilesUrl || !/^\/api\/world\/pmtiles(?:-static)?\//.test(entry.pmtilesUrl)) continue;
          const absoluteUrl = `${window.location.origin}${entry.pmtilesUrl}`;
          const meta = await inspectPmtilesArchive(absoluteUrl);
          if (cancelled || !map || !meta || meta.vectorLayers.length === 0) continue;

          const srcId = `pmtiles-${regionKey}`;
          if (!map.getSource(srcId)) {
            map.addSource(srcId, {
              type: 'vector',
              url: `pmtiles://${absoluteUrl}`,
              minzoom: meta.minZoom,
              maxzoom: meta.maxZoom,
              bounds: meta.bounds,
            });
            const dynamicLayers = buildDynamicPmtilesLayers(srcId, meta);
            for (const spec of dynamicLayers) {
              if (!map.getLayer(spec.id)) {
                map.addLayer(spec.layer, 'settlements-circle');
              }
            }
            foundLayerIds.push(...meta.vectorLayers.map((l) => `${regionKey}:${l}`));
            attached++;
          }
        }
        if (attached > 0) {
          const modeLabel =
            manifest.sourceMode === 'LOCAL_FULL_DATA'
              ? DATA_MODE_LABELS.localFullData
              : DATA_MODE_LABELS.publishedWorld;
          setTileModeLabel(modeLabel);
          setTileModeDetail(
            `Dataset ${manifest.version} · ${attached} PMTiles archive(s) · ${foundLayerIds.length} verified layer(s)`
          );
          setDiscoveredLayers(foundLayerIds);
        }
      });

      mapRef.current = map;
    } catch (err) {
      setMapError(err instanceof Error ? err.message : 'Unable to initialize MapLibre WebGL context');
    }

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, [chunkGeo]);

  // Lightweight live player marker update — never destroys or rebuilds the WebGL map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource('player-pos') as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { label: 'Player' },
            geometry: { type: 'Point', coordinates: [playerLon, playerLat] },
          },
        ],
      });
    }
  }, [playerLat, playerLon]);

  // Lightweight live chunk streaming state update for playable sector bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource('chunk-bounds') as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(chunkBoundsGeo);
    }
  }, [chunkBoundsGeo]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const toggle = (id: string, vis: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', vis ? 'visible' : 'none');
      }
    };
    toggle('settlements-circle', layers.settlements);
    toggle('roads-line', layers.roads);
    toggle('buildings-3d', layers.buildings);
    toggle('pois-circle', layers.pois);
  }, [layers]);

  const flyTo = (lon: number, lat: number, zoom: number, pitch = 45) => {
    mapRef.current?.flyTo({ center: [lon, lat], zoom, pitch, duration: 900 });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="World Map"
      className="fixed inset-0 z-40 flex flex-col md:flex-row bg-[#08090B] text-[#F1ECE2]"
    >
      {/* Left Cartographic Directory & Coverage Sidebar */}
      <aside className="w-full md:w-[300px] lg:w-[340px] shrink-0 bg-[#101216] border-b md:border-b-0 md:border-r border-[#F1ECE2]/12 flex flex-col max-h-[42vh] md:max-h-full overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2
              className="text-2xl font-semibold text-[#F1ECE2]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              World Map
            </h2>
            <div className="text-[11px] text-[#8F8A7F]">
              England &amp; Scotland · Dataset 2026-12-26
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close world map"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto atlas-scroll p-5 flex flex-col gap-5">
          {/* Playable Chunks */}
          <section>
            <div className="text-xs font-medium text-[#C6A667] mb-1">
              Playable 3D Sectors ({ALL_CHUNKS_LIST.length})
            </div>
            <div className="text-[11px] font-medium text-[#DFC389]" data-testid="tile-source-status">
              {tileModeLabel}
            </div>
            <div className="text-[11px] text-[#8F8A7F] mb-2.5">
              {tileModeDetail}
              {discoveredLayers.length > 0 && (
                <div className="mt-1 text-[10px] text-[#CFC7B8]">
                  Layers: {discoveredLayers.slice(0, 6).join(', ')}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto atlas-scroll pr-1">
              {ALL_CHUNKS_LIST.map((c) => {
                const rawState = streamStates[c.chunkId];
                const isActive = c.chunkId === activeChunkId || rawState === 'ACTIVE';
                const isLoaded = !isActive && (loadedChunkIds.includes(c.chunkId) || rawState === 'LOADED');
                const badgeLabel = isActive
                  ? 'Active'
                  : isLoaded
                    ? 'Loaded'
                    : rawState === 'LOADING' || rawState === 'QUEUED'
                      ? 'Streaming'
                      : rawState === 'FAILED'
                        ? 'Failed'
                        : 'Playable';
                const badgeClass = isActive
                  ? 'text-[#DFC389]'
                  : isLoaded
                    ? 'text-[#6EB39E]'
                    : rawState === 'FAILED'
                      ? 'text-[#D96B6B]'
                      : 'text-[#8F8A7F]';
                return (
                  <div
                    key={c.chunkId}
                    data-testid={`chunk-card-${c.chunkId}`}
                    className={`p-3 border ${
                      isActive
                        ? 'border-[#C6A667] bg-[#181B21]'
                        : isLoaded
                          ? 'border-[#4E8A78]/70 bg-[#111716]'
                          : 'border-[#F1ECE2]/14 bg-[#0B0D11]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#F1ECE2]">{c.displayName}</span>
                      <span className={`text-[11px] font-medium whitespace-nowrap ${badgeClass}`}>
                        {badgeLabel}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[#8F8A7F] tabular-nums">
                      {c.counts.buildings} buildings · {c.counts.roads} roads · {c.counts.pois} POIs
                    </div>
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => flyTo(c.origin.lon, c.origin.lat, 16.4, 52)}
                        className="flex-1 py-1.5 text-xs border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#F1ECE2]/40 cursor-pointer whitespace-nowrap"
                      >
                        Inspect Map
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeployChunk(c.chunkId)}
                        className="flex items-center justify-center gap-1 flex-1 py-1.5 text-xs bg-[#C6A667] text-[#08090B] font-semibold hover:bg-[#DFC389] cursor-pointer whitespace-nowrap"
                      >
                        <Navigation className="w-3 h-3" />
                        <span>Deploy</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Search Settlements */}
          <section>
            <label htmlFor="atlas-search" className="block text-xs font-medium text-[#C6A667] mb-2">
              Search Settlements ({UK_SETTLEMENTS.settlements.length} indexed)
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8F8A7F] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="atlas-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="London, Edinburgh, Glasgow..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#0B0D11] border border-[#F1ECE2]/16 text-[#F1ECE2] placeholder:text-[#8F8A7F] focus:border-[#C6A667] outline-none"
              />
            </div>
            <div className="mt-2 flex gap-1">
              {(['all', 'england', 'scotland'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setSelectedRegion(r)}
                  className={`flex-1 py-1 text-[11px] capitalize cursor-pointer ${
                    selectedRegion === r
                      ? 'bg-[#C6A667]/20 text-[#DFC389] border border-[#C6A667]/45'
                      : 'bg-[#0B0D11] text-[#8F8A7F] border border-[#F1ECE2]/10 hover:text-[#F1ECE2]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <div className="mt-2 max-h-40 overflow-y-auto atlas-scroll divide-y divide-[#F1ECE2]/8 border border-[#F1ECE2]/10 bg-[#0B0D11]">
              <div className="px-3 py-2 text-[10px] text-[#8F8A7F]">{UK_SETTLEMENTS.settlements.length} indexed markers · LOAD AREA fetches a live local OSM sector, not a full city download.</div>
              <div className="px-3 py-2 border-t border-[#F1ECE2]/8">
                <div className="text-[10px] text-[#8F8A7F] mb-1">You can also click anywhere inside the England or Scotland outline to choose an unindexed location.</div>
                {selectedMapArea ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0 text-[10px] text-[#DFC389] truncate">
                      {selectedMapArea.region.toUpperCase()} · {selectedMapArea.lat.toFixed(4)}, {selectedMapArea.lon.toFixed(4)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeploySettlement(selectedMapArea)}
                      className="shrink-0 border border-[#C6A667]/55 bg-[#C6A667]/15 px-2 py-1.5 text-[9px] text-[#DFC389] hover:bg-[#C6A667]/25 cursor-pointer"
                    >
                      LOAD SELECTED AREA
                    </button>
                  </div>
                ) : (
                  <div className="text-[10px] text-[#8F8A7F]">No custom location selected.</div>
                )}
              </div>
              {searchResults.map((s) => (
                <div key={s.id} className="flex items-center gap-2 px-2 py-2 hover:bg-[#181B21]">
                  <button
                    type="button"
                    onClick={() => flyTo(s.lon, s.lat, 11.2, 20)}
                    className="flex-1 min-w-0 flex flex-col text-left cursor-pointer"
                    aria-label={`Fly map to ${s.name}`}
                  >
                    <span className="text-[#F1ECE2] truncate">{s.name}</span>
                    <span className="text-[10px] text-[#8F8A7F] capitalize">{s.region} · {s.place}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeploySettlement(s)}
                    className="shrink-0 border border-[#C6A667]/45 bg-[#C6A667]/10 px-2 py-1.5 text-[9px] tracking-wide text-[#DFC389] hover:bg-[#C6A667]/20 cursor-pointer"
                    aria-label={`Load live 3D OpenStreetMap sector near ${s.name}`}
                    title="Load a real local OSM gameplay sector"
                  >
                    LOAD AREA
                  </button>
                </div>
              ))}
              {searchResults.length === 0 && (
                <div className="p-3 text-xs text-[#8F8A7F]">No matching settlement found.</div>
              )}
            </div>
          </section>

          {/* Layer Visibility */}
          <section>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#C6A667] mb-2">
              <Layers className="w-3.5 h-3.5" />
              <span>Map Layers</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['settlements', 'Settlements'],
                  ['roads', 'Street Network'],
                  ['buildings', '3D Footprints'],
                  ['pois', 'POIs'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className={`py-1.5 px-2 text-[11px] border cursor-pointer whitespace-nowrap ${
                    layers[key]
                      ? 'border-[#C6A667]/55 bg-[#C6A667]/15 text-[#F1ECE2]'
                      : 'border-[#F1ECE2]/12 bg-[#0B0D11] text-[#8F8A7F]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Bookmarks */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-[#C6A667]">
                <Bookmark className="w-3.5 h-3.5" />
                <span>Bookmarks</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  onAddBookmark({
                    id: `bm-${Date.now()}`,
                    label: `Pin ${cursorCoords.lat.toFixed(3)}, ${cursorCoords.lon.toFixed(3)}`,
                    regionId: cursorCoords.lat >= 55.2 ? 'scotland' : 'england',
                    lat: Number(cursorCoords.lat.toFixed(5)),
                    lon: Number(cursorCoords.lon.toFixed(5)),
                  })
                }
                className="text-[11px] text-[#CFC7B8] hover:text-[#DFC389] cursor-pointer"
              >
                + Save View
              </button>
            </div>
            <div className="flex flex-col gap-1">
              {bookmarks.map((bm) => (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() => flyTo(bm.lon, bm.lat, bm.chunkId ? 16 : 11, bm.chunkId ? 50 : 20)}
                  className="flex items-center justify-between px-2.5 py-1.5 text-xs bg-[#0B0D11] border border-[#F1ECE2]/10 hover:border-[#C6A667]/40 text-left cursor-pointer"
                >
                  <span className="text-[#F1ECE2] truncate">{bm.label}</span>
                  <span className="text-[11px] text-[#8F8A7F] capitalize">{bm.regionId}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Truthful Coverage Status */}
          <section className="border-t border-[#F1ECE2]/12 pt-4 text-[11px] text-[#8F8A7F] leading-relaxed">
            <div className="text-[#CFC7B8] font-medium mb-1.5">Region Availability Hierarchy</div>
            <div className="flex flex-col gap-1.5 mb-2">
              {countryNodes.map((node) => (
                <div
                  key={node.id}
                  data-testid={`region-status-${node.countryId}`}
                  className="flex items-center justify-between bg-[#0B0D11] border border-[#F1ECE2]/10 px-2.5 py-1.5"
                >
                  <span className="text-[#F1ECE2] font-medium">{node.name}</span>
                  <span className="text-[10px] tracking-wider uppercase text-[#C6A667]">
                    {node.state} · {node.playableChunkIds.length} PLAYABLE
                  </span>
                </div>
              ))}
            </div>
            <div>
              England Geofabrik PBF: {(WORLD_MANIFEST.regionalSources.england.fileSizeBytes / 1e9).toFixed(2)} GB
              verified remotely (not bundled).
            </div>
            <div>
              Scotland Geofabrik PBF: {(WORLD_MANIFEST.regionalSources.scotland.fileSizeBytes / 1e6).toFixed(0)} MB
              verified remotely (not bundled).
            </div>
            <div className="mt-1">
              Detailed playable chunks: {ALL_CHUNKS_LIST.length} real OSM districts (5 England, 3 Scotland).
              Full-country extracts discovered: 47 England regions (0 processed) &amp; 5 Scotland bbox bands (0 processed).
              Remote R2 activation pending.
            </div>
          </section>
        </div>
      </aside>

      {/* Main MapLibre Viewport */}
      <div className="relative flex-1 min-h-[340px] bg-[#090C11]">
        <div ref={mapContainerRef} className="w-full h-full" data-testid="world-map-canvas" />
        {mapError && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#090C11] p-6 text-center text-sm text-[#CFC7B8]">
            <div>
              <div className="text-[#DFC389] font-medium mb-1">MapLibre WebGL Unavailable</div>
              <div className="text-xs text-[#8F8A7F]">{mapError}</div>
            </div>
          </div>
        )}
        <div
          className="pointer-events-none absolute top-4 left-4 bg-[#0B0D11]/90 border border-[#F1ECE2]/14 px-3 py-1.5 text-[11px] text-[#CFC7B8] tabular-nums"
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          {cursorCoords.lat.toFixed(4)}°N, {Math.abs(cursorCoords.lon).toFixed(4)}°
          {cursorCoords.lon >= 0 ? 'E' : 'W'} · Z{zoomLevel}
        </div>
        <div className="pointer-events-none absolute bottom-4 left-4 bg-[#0B0D11]/88 border border-[#F1ECE2]/12 px-3 py-1.5 text-[11px] text-[#CFC7B8]">
          © OpenStreetMap contributors (ODbL)
        </div>
      </div>
    </div>
  );
}
