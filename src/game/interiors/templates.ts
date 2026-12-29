import type { InteriorTemplateId, OsmBuilding, RegionId } from '../../shared/types/atlas';
import { getCityIdentityProfile, getCityNpcName } from '../world/cityIdentity';
import { footprintDimensions } from '../../geospatial/transforms';

export interface InteriorProp {
  id: string;
  kind: 'counter' | 'table' | 'chair' | 'desk' | 'shelf' | 'sofa' | 'plinth' | 'lamp' | 'bed' | 'pillar' | 'reception' | 'plant' | 'elevator';
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: number;
  rotY?: number;
  collidable: boolean;
  investigationClueId?: string;
  investigationClueLabel?: string;
}

export interface InteriorNpcSlot {
  id: string;
  name: string;
  role: string;
  x: number;
  z: number;
  yaw: number;
  pose: 'stand' | 'sit';
  greeting: string;
}

export interface InteriorLayout {
  buildingId: string;
  buildingName: string;
  templateId: InteriorTemplateId;
  width: number;
  depth: number;
  ceilingHeight: number;
  wallColor: number;
  floorColor: number;
  accentColor: number;
  exitDoor: { x: number; z: number; w: number };
  spawn: { x: number; z: number; yaw: number };
  props: InteriorProp[];
  npcs: InteriorNpcSlot[];
  disclaimer: string;
}

/**
 * Underground concourses are fully enclosed: rendering an exterior feature
 * window there would expose an impossible outdoor view through the platform wall.
 */
export function shouldRenderInteriorFeatureWindow(templateId: InteriorTemplateId): boolean {
  return templateId !== 'underground';
}

/** Returns the nearest evidence-bearing prop within the interaction radius. */
export function findNearbyInvestigationClue(
  layout: InteriorLayout,
  x: number,
  z: number,
  radius = 2.8
): InteriorProp | null {
  let nearest: InteriorProp | null = null;
  let nearestDistanceSquared = radius * radius;
  for (const prop of layout.props) {
    if (!prop.investigationClueId) continue;
    const dx = x - prop.x;
    const dz = z - prop.z;
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared <= nearestDistanceSquared) {
      nearest = prop;
      nearestDistanceSquared = distanceSquared;
    }
  }
  return nearest;
}

/**
 * Generates a deterministic category-specific fictional interior layout
 * scaled to the actual imported OpenStreetMap building footprint.
 */
export function generateInteriorLayout(
  building: OsmBuilding,
  chunkId?: string,
  cityName = '',
  regionId: RegionId = 'england'
): InteriorLayout {
  const dims = footprintDimensions(building);
  const width = Math.max(12, Math.min(26, Math.round(dims.width * 0.72)));
  const depth = Math.max(12, Math.min(26, Math.round(dims.depth * 0.72)));
  const cityProfile = getCityIdentityProfile(cityName, regionId);
  const templateId: InteriorTemplateId = building.interiorTemplate ?? 'office';
  const buildingName = building.name ?? `${building.category.charAt(0).toUpperCase() + building.category.slice(1)} Building`;
  const hw = width / 2;
  const hd = depth / 2;

  const props: InteriorProp[] = [];
  const npcs: InteriorNpcSlot[] = [];

  let ceilingHeight = 4.2;
  let wallColor = 0x2a2926;
  let floorColor = 0x3b3329;
  let accentColor = 0xc6a667;

  if (templateId === 'cafe') {
    ceilingHeight = 3.8;
    wallColor = 0x38322c;
    floorColor = 0x5c4632;
    props.push(
      { id: 'c-counter', kind: 'counter', x: 0, z: -hd + 3.0, w: width * 0.56, d: 1.2, h: 1.05, color: 0x2b221c, collidable: true },
      { id: 'c-shelf', kind: 'shelf', x: 0, z: -hd + 0.9, w: width * 0.52, d: 0.6, h: 2.3, color: 0x3a2e25, collidable: true }
    );
    for (let i = -1; i <= 1; i++) {
      const tx = i * Math.min(3.8, width * 0.28);
      props.push(
        { id: `c-tbl-${i}`, kind: 'table', x: tx, z: 0.5, w: 1.2, d: 1.2, h: 0.78, color: 0x6a503a, collidable: true },
        { id: `c-ch1-${i}`, kind: 'chair', x: tx - 0.95, z: 0.5, w: 0.5, d: 0.5, h: 0.48, color: 0x292623, collidable: false },
        { id: `c-ch2-${i}`, kind: 'chair', x: tx + 0.95, z: 0.5, w: 0.5, d: 0.5, h: 0.48, color: 0x292623, collidable: false }
      );
    }
    npcs.push(
      { id: `${building.id}-barista`, name: getCityNpcName(cityName, regionId, building.osmId + 0), role: 'Barista', x: 0, z: -hd + 1.9, yaw: 0, pose: 'stand', greeting: 'Welcome in — take any table near the window if you are waiting on someone.' },
      { id: `${building.id}-patron`, name: getCityNpcName(cityName, regionId, building.osmId + 1), role: 'Café Regular', x: -3.0, z: 0.5, yaw: Math.PI / 2, pose: 'sit', greeting: 'Always quiet this hour before the evening commute picks up.' }
    );
  } else if (templateId === 'restaurant') {
    ceilingHeight = 4.4;
    wallColor = 0x231e1d;
    floorColor = 0x453528;
    props.push(
      { id: 'r-rec', kind: 'reception', x: -hw + 2.4, z: hd - 3.2, w: 1.8, d: 0.8, h: 1.05, color: 0x3b2c20, collidable: true },
      { id: 'r-bar', kind: 'counter', x: 0, z: -hd + 2.4, w: width * 0.6, d: 1.1, h: 1.1, color: 0x2c1f19, collidable: true }
    );
    for (const rx of [-width * 0.27, width * 0.27]) {
      for (const rz of [-1.8, 1.8]) {
        props.push({ id: `r-t-${rx}-${rz}`, kind: 'table', x: rx, z: rz, w: 1.8, d: 1.1, h: 0.78, color: 0xd8d1c5, collidable: true });
      }
    }
    npcs.push({ id: `${building.id}-host`, name: getCityNpcName(cityName, regionId, building.osmId + 2), role: 'Floor Host', x: -hw + 2.4, z: hd - 2.1, yaw: 0, pose: 'stand', greeting: 'Evening service is open. Please keep to the main dining aisle.' });
  } else if (templateId === 'hotel') {
    ceilingHeight = 5.2;
    wallColor = 0x292622;
    floorColor = 0x3d3b37;
    props.push(
      { id: 'h-rec', kind: 'reception', x: 0, z: -hd + 3.2, w: Math.min(7, width * 0.5), d: 1.1, h: 1.08, color: 0x2b241d, collidable: true },
      { id: 'h-sofa1', kind: 'sofa', x: -hw + 2.8, z: 0.5, w: 1.2, d: 3.4, h: 0.85, color: 0x4b3f35, collidable: true },
      { id: 'h-sofa2', kind: 'sofa', x: hw - 2.8, z: 0.5, w: 1.2, d: 3.4, h: 0.85, color: 0x4b3f35, collidable: true },
      { id: 'h-p1', kind: 'pillar', x: -hw + 3.2, z: -hd + 5.8, w: 0.7, d: 0.7, h: ceilingHeight, color: 0x5c574e, collidable: true },
      { id: 'h-p2', kind: 'pillar', x: hw - 3.2, z: -hd + 5.8, w: 0.7, d: 0.7, h: ceilingHeight, color: 0x5c574e, collidable: true },
      { id: 'h-elevator', kind: 'elevator', x: hw - 2.0, z: -hd + 5.1, w: 1.75, d: 0.48, h: 2.85, color: 0x34363a, collidable: true },
      { id: 'h-suite-bed', kind: 'bed', x: 0, z: 1.55, w: 2.18, d: 2.75, h: 0.78, color: 0x77736b, collidable: true },
      { id: 'h-suite-nightstand-left', kind: 'table', x: -1.62, z: 0.85, w: 0.62, d: 0.58, h: 0.56, color: 0x493625, collidable: true },
      { id: 'h-suite-nightstand-right', kind: 'table', x: 1.62, z: 0.85, w: 0.62, d: 0.58, h: 0.56, color: 0x493625, collidable: true }
    );
    npcs.push({ id: `${building.id}-conc`, name: getCityNpcName(cityName, regionId, building.osmId + 3), role: 'Concierge', x: 0, z: -hd + 1.9, yaw: 0, pose: 'stand', greeting: 'Good evening. Messages for guests are held at the desk.' });
  } else if (templateId === 'underground') {
    ceilingHeight = 6.4;
    wallColor = 0x27323a;
    floorColor = 0x4a4c4b;
    accentColor = 0x79b6c6;
    props.push(
      { id: 'u-ticket-hall-counter', kind: 'counter', x: -hw + 2.6, z: -hd + 3.0, w: 2.0, d: 0.85, h: 1.08, color: 0x30383d, collidable: true },
      { id: 'u-information-desk', kind: 'reception', x: hw - 2.8, z: -hd + 3.0, w: 2.6, d: 0.9, h: 1.1, color: 0x2c343b, collidable: true },
      { id: 'u-platform-bench-left', kind: 'chair', x: -hw + 2.2, z: 1.6, w: 2.8, d: 0.72, h: 0.52, color: 0x53636a, collidable: false },
      { id: 'u-platform-bench-right', kind: 'chair', x: hw - 2.2, z: 1.6, w: 2.8, d: 0.72, h: 0.52, color: 0x53636a, collidable: false },
      { id: 'u-route-map', kind: 'shelf', x: 0, z: -hd + 0.9, w: Math.min(5.2, width * 0.46), d: 0.22, h: 2.4, color: 0x25323a, collidable: true },
      { id: 'u-help-point', kind: 'desk', x: 0, z: hd - 3.6, w: 2.3, d: 0.92, h: 0.82, color: 0x343b40, collidable: true },
      { id: 'u-lift', kind: 'elevator', x: hw - 2.1, z: hd - 3.1, w: 1.75, d: 0.48, h: 2.9, color: 0x384047, collidable: true }
    );
    for (let side = -1; side <= 1; side += 2) {
      for (const z of [-hd + 2.0, 0, hd - 2.0]) {
        props.push({
          id: `u-pillar-${side}-${z}`,
          kind: 'pillar',
          x: side * (hw - 1.35),
          z,
          w: 0.72,
          d: 0.72,
          h: ceilingHeight,
          color: 0x62666a,
          collidable: true,
        });
      }
    }
    npcs.push(
      { id: `${building.id}-station-host`, name: getCityNpcName(cityName, regionId, building.osmId + 11), role: 'Station Attendant', x: -hw + 2.6, z: -hd + 1.8, yaw: 0, pose: 'stand', greeting: 'The station concourse is open. Please keep the centre aisle clear.' },
      { id: `${building.id}-commuter`, name: getCityNpcName(cityName, regionId, building.osmId + 12), role: 'Commuter', x: hw - 2.4, z: 1.5, yaw: Math.PI, pose: 'sit', greeting: 'The next service is shown on the departures board.' }
    );
  } else if (templateId === 'safehouse') {
    ceilingHeight = 3.6;
    wallColor = 0x252d34;
    floorColor = 0x343a3d;
    accentColor = 0x9a835e;
    props.push(
      { id: 'safe-ops-desk', kind: 'desk', x: -hw + 3.0, z: -hd + 2.6, w: 3.0, d: 1.15, h: 0.82, color: 0x353b3f, collidable: true },
      { id: 'safe-analysis-desk', kind: 'desk', x: hw - 3.0, z: -hd + 2.6, w: 2.6, d: 1.05, h: 0.82, color: 0x393d40, collidable: true },
      { id: 'safe-briefing-table', kind: 'table', x: 0, z: 0.35, w: Math.min(5.4, width * 0.52), d: 2.1, h: 0.82, color: 0x4a4033, collidable: true },
      { id: 'safe-storage-wall', kind: 'shelf', x: 0, z: -hd + 0.75, w: Math.min(6.0, width * 0.58), d: 0.52, h: 2.5, color: 0x30383c, collidable: true },
      { id: 'safe-sofa', kind: 'sofa', x: 0, z: hd - 3.0, w: 3.6, d: 1.05, h: 0.82, color: 0x42494c, collidable: true },
      { id: 'safe-lamp', kind: 'lamp', x: hw - 1.35, z: hd - 1.35, w: 0.42, d: 0.42, h: 1.7, color: 0x222a30, collidable: false }
    );
    npcs.push(
      { id: `${building.id}-safehouse-contact`, name: getCityNpcName(cityName, regionId, building.osmId + 13), role: 'Safehouse Contact', x: 0, z: -hd + 1.9, yaw: 0, pose: 'stand', greeting: 'This location is a quiet operations hub. The briefing materials are on the central table.' },
      { id: `${building.id}-analyst`, name: getCityNpcName(cityName, regionId, building.osmId + 14), role: 'Research Analyst', x: -hw + 3.0, z: -hd + 1.3, yaw: 0, pose: 'stand', greeting: 'The case notes have been organised by location and date.' }
    );
  } else if (templateId === 'private-lounge') {
    ceilingHeight = 5.0;
    wallColor = 0x30262a;
    floorColor = 0x4b3a32;
    accentColor = 0xc0a46b;
    props.push(
      { id: 'lounge-host-desk', kind: 'reception', x: 0, z: -hd + 2.8, w: Math.min(5.6, width * 0.52), d: 0.95, h: 1.08, color: 0x30251f, collidable: true },
      { id: 'lounge-sofa-left', kind: 'sofa', x: -hw + 2.7, z: 0.45, w: 1.2, d: 3.2, h: 0.88, color: 0x584448, collidable: true },
      { id: 'lounge-sofa-right', kind: 'sofa', x: hw - 2.7, z: 0.45, w: 1.2, d: 3.2, h: 0.88, color: 0x584448, collidable: true },
      { id: 'lounge-table-left', kind: 'table', x: -hw + 5.1, z: 0.4, w: 1.35, d: 1.15, h: 0.55, color: 0x322920, collidable: true },
      { id: 'lounge-table-right', kind: 'table', x: hw - 5.1, z: 0.4, w: 1.35, d: 1.15, h: 0.55, color: 0x322920, collidable: true },
      { id: 'lounge-display-shelf', kind: 'shelf', x: 0, z: hd - 0.8, w: Math.min(5.2, width * 0.48), d: 0.5, h: 2.0, color: 0x3d3027, collidable: true },
      { id: 'lounge-pillar-left', kind: 'pillar', x: -hw + 1.2, z: -hd + 1.2, w: 0.62, d: 0.62, h: ceilingHeight, color: 0x696057, collidable: true },
      { id: 'lounge-pillar-right', kind: 'pillar', x: hw - 1.2, z: -hd + 1.2, w: 0.62, d: 0.62, h: ceilingHeight, color: 0x696057, collidable: true }
    );
    npcs.push(
      { id: `${building.id}-lounge-host`, name: getCityNpcName(cityName, regionId, building.osmId + 15), role: 'Private Club Host', x: 0, z: -hd + 1.7, yaw: 0, pose: 'stand', greeting: 'Welcome. The members’ lounge is open for quiet conversation and meetings.' },
      { id: `${building.id}-lounge-guest`, name: getCityNpcName(cityName, regionId, building.osmId + 16), role: 'Guest', x: -hw + 4.2, z: 0.6, yaw: Math.PI, pose: 'sit', greeting: 'It is a rather peaceful room away from the city noise.' }
    );
  } else if (templateId === 'casino-lounge') {
    // Fictional members' gaming-lounge architecture only: no betting,
    // wagering or gambling interaction is represented by this template.
    ceilingHeight = 5.35;
    wallColor = 0x30262a;
    floorColor = 0x403333;
    accentColor = 0xc7a96e;
    props.push(
      { id: 'casino-lounge-host-desk', kind: 'reception', x: 0, z: -hd + 2.7, w: Math.min(5.8, width * 0.54), d: 1.0, h: 1.12, color: 0x241b19, collidable: true },
      { id: 'casino-lounge-feature-display', kind: 'shelf', x: 0, z: hd - 0.82, w: Math.min(5.4, width * 0.48), d: 0.55, h: 2.25, color: 0x34251f, collidable: true },
      { id: 'casino-lounge-centre-plinth', kind: 'plinth', x: 0, z: 0.1, w: 2.35, d: 1.2, h: 0.34, color: 0x70604d, collidable: true },
      { id: 'casino-lounge-pillar-left', kind: 'pillar', x: -hw + 1.15, z: -hd + 1.35, w: 0.72, d: 0.72, h: ceilingHeight, color: 0x75614d, collidable: true },
      { id: 'casino-lounge-pillar-right', kind: 'pillar', x: hw - 1.15, z: -hd + 1.35, w: 0.72, d: 0.72, h: ceilingHeight, color: 0x75614d, collidable: true },
      { id: 'casino-lounge-floor-lamp-left', kind: 'lamp', x: -hw + 1.55, z: hd - 1.65, w: 0.42, d: 0.42, h: 1.85, color: 0x272124, collidable: false },
      { id: 'casino-lounge-floor-lamp-right', kind: 'lamp', x: hw - 1.55, z: hd - 1.65, w: 0.42, d: 0.42, h: 1.85, color: 0x272124, collidable: false }
    );
    for (const side of [-1, 1]) {
      const x = side * (hw - 2.2);
      props.push(
        { id: `casino-lounge-sofa-${side}`, kind: 'sofa', x, z: 0.9, w: 1.25, d: 3.0, h: 0.92, color: 0x574047, collidable: true },
        { id: `casino-lounge-side-table-${side}`, kind: 'table', x: side * Math.max(1.6, hw - 4.75), z: 0.65, w: 1.25, d: 0.95, h: 0.58, color: 0x392b25, collidable: true },
        { id: `casino-lounge-guest-chair-${side}`, kind: 'chair', x: side * Math.max(1.6, hw - 4.75), z: 2.1, w: 0.62, d: 0.68, h: 0.5, color: 0x5b4740, collidable: false }
      );
    }
    npcs.push(
      { id: `${building.id}-casino-host`, name: getCityNpcName(cityName, regionId, building.osmId + 31), role: 'Lounge Host', x: 0, z: -hd + 1.85, yaw: 0, pose: 'stand', greeting: 'Welcome. The private lounge is open; the main seating area is through the centre doors.' },
      { id: `${building.id}-casino-steward`, name: getCityNpcName(cityName, regionId, building.osmId + 32), role: 'Floor Steward', x: -hw + 2.1, z: -0.3, yaw: Math.PI / 2, pose: 'stand', greeting: 'The lounge is arranged for private events and quiet conversation.' },
      { id: `${building.id}-casino-guest`, name: getCityNpcName(cityName, regionId, building.osmId + 33), role: 'Lounge Guest', x: hw - 3.0, z: 1.0, yaw: Math.PI, pose: 'sit', greeting: 'The architecture is rather striking; it feels like a restored Mayfair salon.' }
    );
  } else if (templateId === 'retail') {
    ceilingHeight = 3.9;
    wallColor = 0x313336;
    floorColor = 0x4c4c48;
    props.push(
      { id: 's-chk', kind: 'counter', x: 0, z: hd - 3.6, w: 4.0, d: 0.9, h: 1.0, color: 0x25272b, collidable: true },
      { id: 's-sh1', kind: 'shelf', x: -hw + 1.8, z: -1, w: 0.9, d: depth * 0.55, h: 2.0, color: 0x423d36, collidable: true },
      { id: 's-sh2', kind: 'shelf', x: hw - 1.8, z: -1, w: 0.9, d: depth * 0.55, h: 2.0, color: 0x423d36, collidable: true },
      { id: 's-sh3', kind: 'table', x: 0, z: -1.6, w: 3.2, d: 1.3, h: 0.9, color: 0x57524a, collidable: true }
    );
    npcs.push({ id: `${building.id}-clerk`, name: getCityNpcName(cityName, regionId, building.osmId + 4), role: 'Shop Attendant', x: 0, z: hd - 2.6, yaw: Math.PI, pose: 'stand', greeting: 'Let me know if you need anything off the back shelving.' });
  } else if (templateId === 'museum') {
    ceilingHeight = 6.0;
    wallColor = 0x2d2c2a;
    floorColor = 0x56524b;
    accentColor = 0xdfc389;
    props.push(
      { id: 'm-rec', kind: 'reception', x: 0, z: hd - 3.6, w: 4.2, d: 1.0, h: 1.02, color: 0x232220, collidable: true },
      { id: 'm-pl1', kind: 'plinth', x: -width * 0.22, z: -1.6, w: 1.5, d: 1.5, h: 1.35, color: 0x6c675e, collidable: true },
      { id: 'm-pl2', kind: 'plinth', x: width * 0.22, z: -1.6, w: 1.5, d: 1.5, h: 1.35, color: 0x6c675e, collidable: true },
      { id: 'm-p1', kind: 'pillar', x: -hw + 2.5, z: -hd + 3.2, w: 0.85, d: 0.85, h: ceilingHeight, color: 0x69645c, collidable: true },
      { id: 'm-p2', kind: 'pillar', x: hw - 2.5, z: -hd + 3.2, w: 0.85, d: 0.85, h: ceilingHeight, color: 0x69645c, collidable: true }
    );
    npcs.push(
      { id: `${building.id}-curator`, name: getCityNpcName(cityName, regionId, building.osmId + 5), role: 'Visitor Services', x: 0, z: hd - 2.5, yaw: Math.PI, pose: 'stand', greeting: 'Welcome to the main hall. This interior is a procedural representation of the public wing.' },
      { id: `${building.id}-visitor`, name: getCityNpcName(cityName, regionId, building.osmId + 6), role: 'Visitor', x: -width * 0.22, z: 0.6, yaw: Math.PI, pose: 'stand', greeting: 'Remarkable masonry in these old civic halls.' }
    );
  } else if (templateId === 'residential') {
    ceilingHeight = 3.2;
    wallColor = 0x3b3833;
    floorColor = 0x5c4b39;
    props.push(
      { id: 'res-sofa', kind: 'sofa', x: -hw + 2.4, z: -1.2, w: 1.1, d: 2.8, h: 0.82, color: 0x454b52, collidable: true },
      { id: 'res-tbl', kind: 'table', x: -hw + 4.4, z: -1.2, w: 1.2, d: 1.6, h: 0.55, color: 0x362b21, collidable: true },
      { id: 'res-bed', kind: 'bed', x: hw - 2.6, z: -hd + 2.6, w: 2.1, d: 2.4, h: 0.72, color: 0x6d6a64, collidable: true },
      { id: 'res-shelf', kind: 'shelf', x: 0, z: -hd + 0.7, w: 3.0, d: 0.55, h: 2.0, color: 0x3b2f24, collidable: true }
    );
  } else {
    // office
    ceilingHeight = 3.8;
    wallColor = 0x26292e;
    floorColor = 0x34383f;
    props.push(
      { id: 'o-rec', kind: 'reception', x: 0, z: hd - 3.6, w: 4.4, d: 1.0, h: 1.05, color: 0x1f2125, collidable: true },
      { id: 'o-d1', kind: 'desk', x: -width * 0.25, z: -1.5, w: 2.4, d: 1.0, h: 0.78, color: 0x4d4a44, collidable: true },
      { id: 'o-d2', kind: 'desk', x: width * 0.25, z: -1.5, w: 2.4, d: 1.0, h: 0.78, color: 0x4d4a44, collidable: true },
      { id: 'o-d3', kind: 'desk', x: 0, z: -hd + 2.6, w: 3.4, d: 1.1, h: 0.78, color: 0x3a3733, collidable: true }
    );
    npcs.push(
      { id: `${building.id}-rec`, name: 'Rachel Hughes', role: 'Receptionist', x: 0, z: hd - 2.5, yaw: Math.PI, pose: 'stand', greeting: 'Good evening. Please sign in before moving past the atrium desk.' },
      { id: `${building.id}-analyst`, name: 'Owen Davies', role: 'Desk Officer', x: -width * 0.25, z: -0.4, yaw: Math.PI, pose: 'stand', greeting: 'Quiet floor tonight — just wrapping up the regional ledger.' }
    );
  }

  // Category-aware ambient dressing rounds out each room with believable
  // secondary props instead of leaving broad empty corners in the procedural shell.
  if (templateId !== 'museum') {
    props.push({
      id: `${building.id}-ambient-plant`,
      kind: 'plant',
      x: -hw + 1.25,
      z: hd - 1.35,
      w: 0.82,
      d: 0.82,
      h: 1.55,
      color: 0x3d5741,
      collidable: false,
    });
  }
  if (templateId === 'hotel' || templateId === 'residential' || templateId === 'office' || templateId === 'safehouse' || templateId === 'private-lounge') {
    props.push({
      id: `${building.id}-ambient-floor-lamp`,
      kind: 'lamp',
      x: hw - 1.25,
      z: -hd + 1.35,
      w: 0.42,
      d: 0.42,
      h: 1.62,
      color: 0x242529,
      collidable: false,
    });
  }

  // Regional palettes and deterministic dressing make the same template feel distinct by city.
  wallColor = cityProfile.interiorPalette[0];
  floorColor = cityProfile.interiorPalette[1];
  accentColor = cityProfile.interiorPalette[2];
  const designVariant = Math.abs(building.osmId) % 3;
  if (templateId !== 'museum' && designVariant !== 1) {
    props.push({
      id: `${building.id}-regional-planter`,
      kind: 'plant',
      x: hw - 1.25,
      z: -hd + 1.35,
      w: 0.76,
      d: 0.76,
      h: cityProfile.id === 'cotswolds' || cityProfile.id === 'inverness' ? 1.85 : 1.45,
      color: cityProfile.id === 'manchester' || cityProfile.id === 'glasgow' ? 0x344c3e : 0x466148,
      collidable: false,
    });
  }
  if (templateId === 'office' && designVariant === 2) {
    props.push({
      id: `${building.id}-visitor-chair`,
      kind: 'chair',
      x: hw - 2.3,
      z: hd - 3.0,
      w: 0.58,
      d: 0.62,
      h: 0.48,
      color: 0x4d4b47,
      collidable: false,
    });
  }
  if (templateId === 'retail' && designVariant === 1) {
    props.push({
      id: `${building.id}-feature-table`,
      kind: 'table',
      x: 0,
      z: hd - 3.0,
      w: 2.2,
      d: 1.0,
      h: 0.86,
      color: cityProfile.interiorPalette[2],
      collidable: true,
    });
  }

  // Story clues are placed only in their authored campaign buildings.
  // Other procedural interiors remain ordinary explorable spaces.
  if (chunkId === 'england-london-whitehall') {
    if (building.id === 'osm-way-139806330' && templateId === 'office') {
      const desk = props.find((prop) => prop.id === 'o-d1');
      if (desk) { desk.investigationClueId = 'clue-double-seal'; desk.investigationClueLabel = 'Inspect the duplicate seal'; }
    } else if (building.id === 'osm-way-256497249' && templateId === 'office') {
      const catalogueDesk = props.find((prop) => prop.id === 'o-d1');
      if (catalogueDesk) { catalogueDesk.investigationClueId = 'clue-glass-catalogue'; catalogueDesk.investigationClueLabel = 'Inspect the catalogue entry'; }
      const cabinetDesk = props.find((prop) => prop.id === 'o-d2');
      if (cabinetDesk) { cabinetDesk.investigationClueId = 'clue-cabinet-dust-line'; cabinetDesk.investigationClueLabel = 'Inspect the cabinet dust trace'; }
    } else if (building.id === 'osm-way-1457455332' && templateId === 'cafe') {
      const tables = props.filter((prop) => prop.kind === 'table');
      if (tables[0]) { tables[0].investigationClueId = 'clue-witness-note'; tables[0].investigationClueLabel = 'Inspect the witness notebook'; }
      if (tables[1]) { tables[1].investigationClueId = 'clue-courier-slip'; tables[1].investigationClueLabel = 'Inspect the courier slip'; }
    }
  } else if (chunkId === 'scotland-edinburgh-oldtown') {
    if (building.id === 'osm-way-42402002' && templateId === 'retail') {
      const shelf = props.find((prop) => prop.id === 's-sh1');
      if (shelf) { shelf.investigationClueId = 'clue-northern-annotation'; shelf.investigationClueLabel = 'Inspect the annotated volume'; }
    } else if (building.id === 'osm-way-616305960' && templateId === 'hotel') {
      const reception = props.find((prop) => prop.kind === 'reception');
      if (reception) { reception.investigationClueId = 'clue-guest-ledger'; reception.investigationClueLabel = 'Inspect the guest ledger'; }
    }
  }

  return {
    buildingId: building.id,
    buildingName,
    templateId,
    width,
    depth,
    ceilingHeight,
    wallColor,
    floorColor,
    accentColor,
    exitDoor: { x: 0, z: hd - 0.15, w: 2.4 },
    spawn: { x: 0, z: hd - 2.0, yaw: 0 }, // Facing -Z into the room
    props,
    npcs,
    disclaimer: 'Fictional procedural interior layout — not a verified real-world floor plan.',
  };
}
