import test from 'node:test';
import assert from 'node:assert/strict';
import { convertFeaturesToWorldChunk } from '../../geospatial/ingestion';
import { generateInteriorLayout, shouldRenderInteriorFeatureWindow } from '../../game/interiors/templates';

const ring = (west: number, south: number) => [[
  [west, south],
  [west + 0.00022, south],
  [west + 0.00022, south + 0.00018],
  [west, south + 0.00018],
  [west, south],
]];

test('station buildings receive an enterable underground concourse layout', () => {
  const report = convertFeaturesToWorldChunk({
    chunkId: 'england-london-interior-test',
    regionId: 'england',
    city: 'London',
    district: 'Westminster',
    displayName: 'London Interior Templates',
    bounds: { south: 51.502, west: -0.127, north: 51.505, east: -0.124 },
    features: [{
      id: 'way/81001',
      osmId: 81001,
      properties: { building: 'train_station', railway: 'station', name: 'Fictional London Station' },
      geometry: { type: 'Polygon', coordinates: ring(-0.126, 51.503) },
    }],
    source: 'unit-test',
    datasetVersion: '1.0.0',
  });

  assert.equal(report.chunk.buildings.length, 1);
  const building = report.chunk.buildings[0];
  assert.equal(building.category, 'station');
  assert.equal(building.interiorTemplate, 'underground');
  assert.equal(building.enterable, true);

  const layout = generateInteriorLayout(building, report.chunk.chunkId, 'London', 'england');
  assert.equal(layout.templateId, 'underground');
  assert.ok(layout.ceilingHeight >= 6);
  assert.ok(layout.props.some((prop) => prop.id === 'u-route-map'));
  assert.ok(layout.props.some((prop) => prop.kind === 'elevator'));
  assert.ok(layout.props.some((prop) => prop.kind === 'pillar'));
  assert.ok(layout.npcs.some((npc) => npc.role === 'Station Attendant'));
  assert.match(layout.disclaimer, /Fictional procedural interior/);
});

test('luxury hotel interiors include a full elevator fixture', () => {
  const report = convertFeaturesToWorldChunk({
    chunkId: 'england-london-hotel-test',
    regionId: 'england',
    city: 'London',
    district: 'Mayfair',
    displayName: 'London Hotel Interior',
    bounds: { south: 51.502, west: -0.127, north: 51.505, east: -0.124 },
    features: [{
      id: 'way/81004',
      osmId: 81004,
      properties: { building: 'hotel', tourism: 'hotel', name: 'Fictional Mayfair Hotel' },
      geometry: { type: 'Polygon', coordinates: ring(-0.126, 51.503) },
    }],
    source: 'unit-test',
    datasetVersion: '1.0.0',
  });
  assert.equal(report.chunk.buildings.length, 1);
  const hotel = report.chunk.buildings[0];
  assert.equal(hotel.interiorTemplate, 'hotel');
  const layout = generateInteriorLayout(hotel, report.chunk.chunkId, 'London', 'england');
  const elevator = layout.props.find((prop) => prop.kind === 'elevator');
  const guestBed = layout.props.find((prop) => prop.id === 'h-suite-bed');
  assert.ok(elevator);
  assert.ok(elevator.w >= 1.5);
  assert.ok(elevator.h >= 2.7);
  assert.ok(guestBed, 'hotel suite should provide a guest bed for the self-hosted bedroom set');
  assert.equal(guestBed.kind, 'bed');
});

test('authored safehouse and private lounge tags create distinct, enterable fictional interiors', () => {
  const report = convertFeaturesToWorldChunk({
    chunkId: 'england-london-authored-interiors',
    regionId: 'england',
    city: 'London',
    district: 'Westminster',
    displayName: 'Authored Interior Test',
    bounds: { south: 51.502, west: -0.127, north: 51.505, east: -0.124 },
    features: [
      {
        id: 'way/81002',
        osmId: 81002,
        properties: { building: 'office', 'game:interior': 'safehouse', name: 'Fictional Operations Annex' },
        geometry: { type: 'Polygon', coordinates: ring(-0.1258, 51.503) },
      },
      {
        id: 'way/81003',
        osmId: 81003,
        properties: { building: 'commercial', 'game:interior': 'private-lounge', name: 'Fictional Members Lounge' },
        geometry: { type: 'Polygon', coordinates: ring(-0.1255, 51.503) },
      },
    ],
    source: 'unit-test',
    datasetVersion: '1.0.0',
  });

  assert.equal(report.chunk.buildings.length, 2);
  const safehouse = report.chunk.buildings.find((building) => building.osmId === 81002);
  const lounge = report.chunk.buildings.find((building) => building.osmId === 81003);
  assert.ok(safehouse && lounge);
  assert.equal(safehouse.interiorTemplate, 'safehouse');
  assert.equal(lounge.interiorTemplate, 'private-lounge');
  assert.equal(safehouse.enterable, true);
  assert.equal(lounge.enterable, true);

  const safehouseLayout = generateInteriorLayout(safehouse, report.chunk.chunkId, 'London', 'england');
  const loungeLayout = generateInteriorLayout(lounge, report.chunk.chunkId, 'London', 'england');
  assert.ok(safehouseLayout.props.some((prop) => prop.id === 'safe-briefing-table'));
  assert.ok(safehouseLayout.npcs.some((npc) => npc.role === 'Safehouse Contact'));
  assert.ok(loungeLayout.props.some((prop) => prop.id === 'lounge-sofa-left'));
  assert.ok(loungeLayout.npcs.some((npc) => npc.role === 'Private Club Host'));
  assert.ok(!loungeLayout.props.some((prop) => /roulette|poker|betting|slot/i.test(prop.id)));
});

test('fictional casino-style lounge tags create a detailed non-gambling interior', () => {
  const report = convertFeaturesToWorldChunk({
    chunkId: 'england-london-fictional-casino-lounge',
    regionId: 'england',
    city: 'London',
    district: 'Mayfair',
    displayName: 'Fictional Casino Lounge',
    bounds: { south: 51.502, west: -0.127, north: 51.505, east: -0.124 },
    features: [{
      id: 'way/81005',
      osmId: 81005,
      properties: {
        building: 'commercial',
        'game:interior': 'casino-lounge',
        name: 'The Meridian Rooms',
      },
      geometry: { type: 'Polygon', coordinates: ring(-0.1256, 51.503) },
    }],
    source: 'unit-test',
    datasetVersion: '1.0.0',
  });

  assert.equal(report.chunk.buildings.length, 1);
  const venue = report.chunk.buildings[0];
  assert.equal(venue.category, 'commercial');
  assert.equal(venue.interiorTemplate, 'casino-lounge');
  assert.equal(venue.enterable, true);

  const layout = generateInteriorLayout(venue, report.chunk.chunkId, 'London', 'england');
  assert.equal(layout.templateId, 'casino-lounge');
  assert.ok(layout.ceilingHeight >= 5);
  assert.ok(layout.props.some((prop) => prop.id === 'casino-lounge-host-desk' && prop.kind === 'reception'));
  assert.ok(layout.props.some((prop) => prop.kind === 'sofa'));
  assert.ok(layout.props.some((prop) => prop.kind === 'table'));
  assert.ok(layout.props.some((prop) => prop.kind === 'pillar'));
  assert.ok(layout.npcs.some((npc) => npc.role === 'Lounge Host'));
  assert.ok(layout.npcs.some((npc) => npc.role === 'Floor Steward'));
  assert.ok(!layout.props.some((prop) => /bet|wager|roulette|poker|slot|gambl/i.test(prop.id)));
  assert.match(layout.disclaimer, /Fictional procedural interior/);
});
test('underground station interiors stay enclosed while above-ground venues retain feature windows', () => {
  assert.equal(shouldRenderInteriorFeatureWindow('underground'), false);
  assert.equal(shouldRenderInteriorFeatureWindow('hotel'), true);
  assert.equal(shouldRenderInteriorFeatureWindow('casino-lounge'), true);
  assert.equal(shouldRenderInteriorFeatureWindow('safehouse'), true);
});
