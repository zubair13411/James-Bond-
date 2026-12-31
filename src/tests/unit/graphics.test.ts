import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bindMocapClipsToHumanRig, retarget100StyleBvhClip, retarget100StyleWavingClip } from '../../game/animation/mocapPipeline';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  advanceGameTimeMinutes,
  computeAtmosphereState,
  GAME_MINUTES_PER_REAL_SECOND,
  computeWetnessMaterialParams,
  isValidWeatherMode,
  resolveAutoGraphicsPreset,
  resolveEffectiveGraphics,
} from '../../game/world/graphicsConfig';
import {
  computeBuildingArchitectureSpec,
  computeFacadeModuleLayout,
  mapOsmMaterialToStyle,
  sanitizeFootprint,
} from '../../game/world/buildingGenerator';
import {
  createStreetSteamSystem,
  updateStreetSteam,
} from '../../game/world/streetEnvironment';
import {
  AssetPipeline,
  DEFAULT_ASSET_MANIFEST,
  validateAssetManifestEntry,
  type AssetManifestEntry,
} from '../../game/assets/assetPipeline';
import { DEFAULT_SETTINGS, getTimeOfDayLabel, loadLocalSettings, migrateSavePayload } from '../../game/state';
import type { OsmBuilding } from '../../shared/types/atlas';
import { createHumanRig, disposeHumanRig, sampleSpeechBoundaryViseme, sampleTextViseme, updateHumanRigAnimation } from '../../game/world/models';


function makeBuilding(overrides: Partial<OsmBuilding> = {}): OsmBuilding {
  return {
    id: 'b-test-1',
    osmId: 90123,
    name: 'Test Building',
    category: 'commercial',
    osmBuildingTag: 'commercial',
    height: 18,
    levels: 5,
    heightEstimated: false,
    roofShape: 'flat',
    material: 'stone',
    address: null,
    coordinates: [
      [-0.126, 51.504],
      [-0.1258, 51.504],
      [-0.1258, 51.5042],
      [-0.126, 51.5042],
    ],
    footprint: [
      [0, 0],
      [14, 0],
      [14, 10],
      [0, 10],
    ],
    center: [7, 5],
    centerLatLon: [-0.1259, 51.5041],
    interiorTemplate: 'office',
    enterable: true,
    source: 'test-osm',
    ...overrides,
  };
}

test('resolveAutoGraphicsPreset adapts cleanly to Software GL, GPU limits, and FPS', () => {
  assert.equal(
    resolveAutoGraphicsPreset({
      isSoftwareGl: true,
      maxTextureSize: 16384,
      devicePixelRatio: 2,
      viewportWidth: 1440,
      viewportHeight: 900,
    }),
    'LOW'
  );
  assert.equal(
    resolveAutoGraphicsPreset({
      isSoftwareGl: false,
      maxTextureSize: 8192,
      devicePixelRatio: 1.5,
      viewportWidth: 1920,
      viewportHeight: 1080,
      observedFps: 58,
    }),
    'HIGH'
  );
  assert.equal(
    resolveAutoGraphicsPreset({
      isSoftwareGl: false,
      maxTextureSize: 8192,
      devicePixelRatio: 1.5,
      viewportWidth: 1920,
      viewportHeight: 1080,
      observedFps: 18,
    }),
    'LOW'
  );
  assert.equal(
    resolveAutoGraphicsPreset({
      isSoftwareGl: false,
      maxTextureSize: 4096,
      devicePixelRatio: 1,
      viewportWidth: 1280,
      viewportHeight: 720,
      observedFps: 32,
    }),
    'MEDIUM'
  );
});

test('resolveEffectiveGraphics enforces Software GL shadow safety and clamps ranges', () => {
  const res = resolveEffectiveGraphics(
    {
      ...DEFAULT_SETTINGS,
      graphicsPreset: 'ULTRA',
      shadowQuality: 'high',
      renderScale: 5.0,
      viewDistance: 2000,
    },
    {
      isSoftwareGl: true,
      maxTextureSize: 4096,
      devicePixelRatio: 2,
      viewportWidth: 1440,
      viewportHeight: 900,
    },
    8
  );
  assert.equal(res.shadowQuality, 'off');
  assert.equal(res.pixelRatioCap, 1.0);
  assert.equal(res.renderScale, 1.5);
  assert.equal(res.viewDistance, 850);
});

test('game clock advances smoothly through a 60-minute full day and wraps at midnight', () => {
  assert.equal(GAME_MINUTES_PER_REAL_SECOND, 0.4);
  assert.ok(Math.abs(advanceGameTimeMinutes(359.8, 1) - 360.2) < 1e-9);
  assert.ok(Math.abs(advanceGameTimeMinutes(1439.8, 1) - 0.2) < 1e-9);
  assert.equal(advanceGameTimeMinutes(480, 60 * 60), 480, '60 real minutes must complete one in-game day');
  assert.equal(advanceGameTimeMinutes(480, 30 * 60), 1200, '30 real minutes from 08:00 should reach 20:00');
  assert.equal(advanceGameTimeMinutes(420, 0), 420);
  assert.equal(advanceGameTimeMinutes(420, -5), 420);
  assert.equal(advanceGameTimeMinutes(Number.NaN, 10), 4);
});

test('day-cycle phase labels cover sunrise, morning, midday, afternoon, sunset, evening and night', () => {
  assert.equal(DEFAULT_SETTINGS.gameTimeMinutes, 480);
  assert.equal(DEFAULT_SETTINGS.weather, 'clear');
  assert.equal(getTimeOfDayLabel(6 * 60), 'Sunrise');
  assert.equal(getTimeOfDayLabel(8 * 60), 'Morning');
  assert.equal(getTimeOfDayLabel(12 * 60), 'Midday');
  assert.equal(getTimeOfDayLabel(15 * 60), 'Afternoon');
  assert.equal(getTimeOfDayLabel(18 * 60), 'Sunset');
  assert.equal(getTimeOfDayLabel(20 * 60), 'Evening');
  assert.equal(getTimeOfDayLabel(23 * 60), 'Night');
});

test('legacy night-first launch settings migrate once without overwriting later manual choices', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>([
    ['project_atlas_settings_v1', JSON.stringify({ gameTimeMinutes: 17 * 60 + 40, weather: 'fog' })],
  ]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
    },
  });

  try {
    const migrated = loadLocalSettings();
    assert.equal(migrated.gameTimeMinutes, 8 * 60);
    assert.equal(migrated.weather, 'clear');
    assert.equal(storage.get('project_atlas_day_cycle_start_migration_v1'), 'applied');

    storage.set('project_atlas_settings_v1', JSON.stringify({
      ...migrated,
      gameTimeMinutes: 19 * 60 + 10,
      weather: 'fog',
    }));
    const laterChoice = loadLocalSettings();
    assert.equal(laterChoice.gameTimeMinutes, 19 * 60 + 10);
    assert.equal(laterChoice.weather, 'fog');
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
    }
  }
});

test('computeAtmosphereState handles all 6 weather modes and time-of-day lighting curves', () => {
  for (const w of ['clear', 'cloudy', 'overcast', 'rain', 'fog', 'mist'] as const) {
    assert.equal(isValidWeatherMode(w), true);
  }
  assert.equal(isValidWeatherMode('blizzard'), false);

  const noonClear = computeAtmosphereState(12 * 60, 'clear');
  const nightClear = computeAtmosphereState(23 * 60, 'clear');
  const sunsetFog = computeAtmosphereState(18 * 60, 'fog');
  const dayRain = computeAtmosphereState(13 * 60, 'rain');
  const dayMist = computeAtmosphereState(13 * 60, 'mist');
  const dayCloudy = computeAtmosphereState(13 * 60, 'cloudy');

  assert.ok(noonClear.dayFactor > 0.9);
  assert.ok(nightClear.nightFactor > 0.9);
  assert.ok(nightClear.sunIntensity < 0.01, 'direct sunlight must be off at night');
  assert.equal(noonClear.timePeriod, 'midday');
  assert.ok(nightClear.windowEmissiveIntensity > noonClear.windowEmissiveIntensity * 5);
  assert.ok(nightClear.lampLightIntensity > noonClear.lampLightIntensity);
  assert.ok(sunsetFog.twilightFactor > 0.7);
  assert.ok(dayRain.wetness > 0.85);
  assert.equal(dayRain.precipKind, 'rain');
  assert.equal(dayMist.precipKind, 'mist');
  assert.ok(dayMist.wetness > dayCloudy.wetness);
  assert.ok(dayCloudy.cloudCoverage > noonClear.cloudCoverage);
});

test('computeWetnessMaterialParams reduces roughness and increases clearcoat during rain', () => {
  const dry = computeWetnessMaterialParams(0);
  const wet = computeWetnessMaterialParams(1);

  assert.ok(wet.asphaltRoughness < dry.asphaltRoughness);
  assert.ok(wet.asphaltClearcoat > dry.asphaltClearcoat);
  assert.ok(wet.pavementRoughness < dry.pavementRoughness);
  assert.ok(wet.pavementClearcoat > dry.pavementClearcoat);
});

test('sanitizeFootprint rejects degenerate polygons and normalizes winding', () => {
  assert.deepEqual(sanitizeFootprint([]), []);
  assert.deepEqual(sanitizeFootprint([[0, 0], [5, 0], [10, 0]]), []); // collinear
  assert.deepEqual(sanitizeFootprint([[0, 0], [NaN, 1], [2, 2]]), []);

  const valid = sanitizeFootprint([
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
  ]);
  assert.equal(valid.length, 4);
});

test('computeBuildingArchitectureSpec preserves OSM IDs and produces deterministic details', () => {
  const b = makeBuilding();
  const s1 = computeBuildingArchitectureSpec(b, 'england');
  const s2 = computeBuildingArchitectureSpec(b, 'england');
  assert.equal(s1.valid, true);
  assert.equal(s1.osmId, 90123);
  assert.equal(s1.id, 'b-test-1');
  assert.equal(s1.materialStyle, s2.materialStyle);
  assert.equal(s1.roofVariation, s2.roofVariation);
  assert.equal(s1.hasStorefront, true);
  assert.ok(s1.entranceEdge !== null);

  const scot = computeBuildingArchitectureSpec(makeBuilding({ category: 'residential' }), 'scotland');
  assert.equal(scot.valid, true);
  assert.ok(scot.materialStyle === 'edinburgh-sandstone' || scot.materialStyle === 'victorian-brick');

  const invalid = computeBuildingArchitectureSpec(makeBuilding({ footprint: [[0, 0], [1, 0]] }), 'england');
  assert.equal(invalid.valid, false);

  const residential = computeBuildingArchitectureSpec(
    makeBuilding({ osmId: 90124, category: 'residential', height: 18 }),
    'england'
  );
  const residentialRepeat = computeBuildingArchitectureSpec(
    makeBuilding({ osmId: 90124, category: 'residential', height: 18 }),
    'england'
  );
  assert.equal(residential.hasBalconies, true);
  assert.equal(residential.hasBalconies, residentialRepeat.hasBalconies);

  const lowRise = computeBuildingArchitectureSpec(
    makeBuilding({ osmId: 90124, category: 'residential', height: 8 }),
    'england'
  );
  const commercial = computeBuildingArchitectureSpec(
    makeBuilding({ osmId: 90124, category: 'commercial', height: 18 }),
    'england'
  );
  assert.equal(lowRise.hasBalconies, false);
  assert.equal(commercial.hasBalconies, false);
});

test('OSM building material tags override procedural facade variation when explicit', () => {
  assert.equal(mapOsmMaterialToStyle('red_brick', 'england'), 'victorian-brick');
  assert.equal(mapOsmMaterialToStyle('Portland limestone', 'england'), 'portland-stone');
  assert.equal(mapOsmMaterialToStyle('Bath stone', 'england'), 'bath-stone');
  assert.equal(mapOsmMaterialToStyle('local sandstone', 'scotland'), 'edinburgh-sandstone');
  assert.equal(mapOsmMaterialToStyle('reinforced_concrete', 'england'), 'concrete');
  assert.equal(mapOsmMaterialToStyle('timber cladding', 'england'), 'timber-clad');
  assert.equal(mapOsmMaterialToStyle('curtain wall glass', 'england'), 'modern-glass');
  assert.equal(mapOsmMaterialToStyle('rendered stucco', 'england'), 'stucco-plaster');
  assert.equal(mapOsmMaterialToStyle('stone', 'england'), null);
  assert.equal(mapOsmMaterialToStyle('not-a-real-material', 'england'), null);

  const explicit = computeBuildingArchitectureSpec(
    makeBuilding({ material: 'reinforced concrete', category: 'office' }),
    'england',
    'London'
  );
  assert.equal(explicit.materialStyle, 'concrete');

  const brick = computeBuildingArchitectureSpec(
    makeBuilding({ material: 'red brick', category: 'residential' }),
    'england',
    'London'
  );
  assert.equal(brick.materialStyle, 'victorian-brick');

  const unknown = computeBuildingArchitectureSpec(
    makeBuilding({ material: 'stone', category: 'office' }),
    'england',
    'London'
  );
  assert.ok(['portland-stone', 'bath-stone', 'edinburgh-sandstone', 'victorian-brick', 'stucco-plaster', 'modern-glass'].includes(unknown.materialStyle));
});

test('London facade module layout creates repeatable bay piers and floor string courses', () => {
  const layout = computeFacadeModuleLayout(18, 4);
  assert.equal(layout.bayCount, 5);
  assert.equal(layout.pilasterFractions.length, 4);
  assert.equal(layout.floorBandFractions.length, 3);
  assert.ok(layout.pilasterFractions.every((value) => value > 0 && value < 1));
  assert.ok(layout.floorBandFractions.every((value) => value > 0 && value < 1));
  assert.deepEqual(layout, computeFacadeModuleLayout(18, 4));
  assert.deepEqual(computeFacadeModuleLayout(4, 3), {
    bayCount: 0,
    pilasterFractions: [],
    floorBandFractions: [],
  });
});

test('street steam particles remain bounded, update alpha, and disable cleanly', () => {
  const system = createStreetSteamSystem([
    new THREE.Vector3(0, 0.08, 0),
    new THREE.Vector3(25, 0.08, -8),
  ]);
  assert.ok(system);
  assert.equal(system!.emitterPositions.length, 2);
  assert.equal(system!.ages.length, 18);
  assert.equal(system!.points.visible, false);
  updateStreetSteam(system!, 1 / 60, 0.9);
  assert.equal(system!.points.visible, true);
  assert.ok(system!.alpha.some((value) => value > 0));
  assert.ok(Array.from(system!.positions).every(Number.isFinite));
  updateStreetSteam(system!, 1 / 60, 0);
  assert.equal(system!.points.visible, false);
  system!.points.geometry.dispose();
  system!.points.material.dispose();
});

test('AssetPipeline validates manifest, deduplicates loads, retries failures, falls back, and disposes', async () => {
  for (const e of DEFAULT_ASSET_MANIFEST) {
    assert.equal(validateAssetManifestEntry(e), true);
  }
  assert.equal(validateAssetManifestEntry({ id: '' }), false);

  let callCount = 0;
  const manifest: AssetManifestEntry[] = [
    {
      id: 'ext-lamp',
      category: 'street-furniture',
      url: '/virtual/lamp.glb',
      fallbackKind: 'lamp',
      provenance: {
        source: 'Test virtual GLB',
        author: 'Unit Test',
        license: 'CC0-1.0',
        verifiedOriginal: true,
      },
    },
    {
      id: 'ext-broken',
      category: 'prop',
      url: '/virtual/missing.glb',
      fallbackKind: 'generic',
      provenance: {
        source: 'Missing asset test',
        author: 'Unit Test',
        license: 'CC0-1.0',
        verifiedOriginal: true,
      },
    },
  ];

  const pipeline = new AssetPipeline(manifest, {
    maxRetries: 2,
    loaderFn: async (url) => {
      callCount++;
      if (url.includes('missing')) {
        throw new Error('404 Not Found');
      }
      await new Promise((r) => setTimeout(r, 15));
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
      g.add(mesh);
      return g;
    },
  });

  // Concurrent loads for the same asset deduplicate to 1 network fetch
  const [r1, r2] = await Promise.all([pipeline.load('ext-lamp'), pipeline.load('ext-lamp')]);
  assert.equal(r1.source, 'gltf');
  assert.equal(r2.source, 'gltf');
  assert.equal(callCount, 1);

  // Subsequent load uses cache without re-fetching
  const r3 = await pipeline.load('ext-lamp');
  assert.equal(r3.source, 'gltf');
  assert.equal(callCount, 1);

  // Failed load retries maxRetries + 1 times (3) then falls back cleanly
  const beforeFail = callCount;
  const broken = await pipeline.load('ext-broken');
  assert.equal(broken.source, 'procedural-fallback');
  assert.equal(broken.attempts, 3);
  assert.equal(callCount - beforeFail, 3);
  assert.ok(broken.error?.includes('404'));

  // Missing manifest entry falls back safely
  const unknown = await pipeline.load('unknown-id');
  assert.equal(unknown.source, 'procedural-fallback');

  assert.equal(pipeline.getStats().cachedGltfCount, 1);
  assert.equal(pipeline.getStats().failedCount, 1);

  pipeline.dispose();
  assert.equal(pipeline.getStats().disposed, true);
  assert.equal(pipeline.getStats().cachedGltfCount, 0);
});

test('100STYLE BVH mocap retargets real neutral walk and idle recordings onto the production humanoid rig', () => {
  const walkText = readFileSync(new URL('../../../public/mocap/100style/neutral-forward-walk.bvh', import.meta.url), 'utf8');
  const idleText = readFileSync(new URL('../../../public/mocap/100style/neutral-idle.bvh', import.meta.url), 'utf8');
  const runText = readFileSync(new URL('../../../public/mocap/100style/neutral-forward-run.bvh', import.meta.url), 'utf8');
  const rig = createHumanRig({ coatColor: 0x26313a, trouserColor: 0x17191e });

  try {
    const walk = retarget100StyleBvhClip(walkText, rig, 'test-100style-walk', 30);
    const idle = retarget100StyleBvhClip(idleText, rig, 'test-100style-idle', 30);
    const run = retarget100StyleBvhClip(runText, rig, 'test-100style-run', 30);
    assert.equal(walk.sourceFrameRate, 60);
    assert.equal(idle.sourceFrameRate, 60);
    assert.equal(run.sourceFrameRate, 60);
    assert.equal(walk.mappedJointCount, 12);
    assert.equal(idle.mappedJointCount, 12);
    assert.equal(run.mappedJointCount, 12);
    assert.equal(walk.sourceJointCount, 28);
    assert.equal(idle.sourceJointCount, 28);
    assert.equal(run.sourceJointCount, 28);
    assert.ok(walk.durationSeconds > 39 && walk.durationSeconds < 41);
    assert.ok(idle.durationSeconds > 14 && idle.durationSeconds < 16);
    assert.ok(run.durationSeconds > 1.2 && run.durationSeconds < 1.5);
    assert.ok(walk.clip.tracks.some((track) => track.name.includes('bones[spine]')));
    assert.ok(walk.clip.tracks.some((track) => track.name.includes('bones[leftLeg]')));
    assert.ok(walk.clip.tracks.some((track) => track.name.includes('bones[rightCalf]')));
    assert.ok(idle.clip.tracks.length > 0);
    assert.ok(run.clip.tracks.some((track) => track.name.includes('bones[leftLeg]')));
    assert.ok(run.clip.tracks.some((track) => track.name.includes('bones[rightCalf]')));

    bindMocapClipsToHumanRig(rig, { walk: walk.clip, idle: idle.clip, run: run.clip });
    assert.equal(rig.animationActions.walk.getClip().name, 'test-100style-walk');
    assert.equal(rig.animationActions.idle.getClip().name, 'test-100style-idle');
    assert.equal(rig.animationActions.run.getClip().name, 'test-100style-run');

    const leftLegBefore = rig.leftLeg.quaternion.clone();
    rig.animationActions.walk.reset().play();
    rig.mixer.update(0.35);
    assert.ok(rig.animationActions.walk.isRunning(), 'retargeted walk action must play on the bound character skeleton');
    assert.ok(rig.leftLeg.quaternion.angleTo(leftLegBefore) > 0.001, 'retargeted mocap must change a mapped target joint rotation');

    const leftLegBeforeRun = rig.leftLeg.quaternion.clone();
    rig.animationActions.run.reset().play();
    rig.mixer.update(0.22);
    assert.ok(rig.animationActions.run.isRunning(), 'retargeted run action must play on the bound character skeleton');
    assert.ok(rig.leftLeg.quaternion.angleTo(leftLegBeforeRun) > 0.001, 'run mocap must change a mapped target joint rotation');
  } finally {
    disposeHumanRig(rig);
  }
});

test('100STYLE captured waving gesture retargets body, head and both arm chains and plays on the humanoid rig', () => {
  const wavingText = readFileSync(new URL('../../../public/mocap/100style/waving-idle.json', import.meta.url), 'utf8');
  const rig = createHumanRig({ coatColor: 0x26313a, trouserColor: 0x17191e });

  try {
    const waving = retarget100StyleWavingClip(wavingText, rig);
    assert.equal(waving.durationSeconds, 2.533);
    assert.equal(waving.sourceFrameRate, 30);
    assert.equal(waving.sourceJointCount, 28);
    assert.equal(waving.mappedJointCount, 6);
    for (const trackName of [
      'spine.quaternion',
      'head.quaternion',
      'leftArm.quaternion',
      'leftArm.position',
      'leftForearm.quaternion',
      'rightArm.quaternion',
      'rightArm.position',
      'rightForearm.quaternion',
    ]) {
      assert.ok(waving.clip.tracks.some((track) => track.name === trackName), 'missing retargeted gesture track ' + trackName);
    }
    for (const track of waving.clip.tracks) {
      assert.ok(Array.from(track.values).every(Number.isFinite), 'gesture track values must be finite');
    }

    bindMocapClipsToHumanRig(rig, { greet: waving.clip });
    assert.equal(rig.animationActions.greet.getClip().name, '100style-capture-wave');
    const rightArmBefore = rig.rightArm.quaternion.clone();
    const rightArmPositionBefore = rig.rightArm.position.clone();
    const rightForearmBefore = rig.rightForearm.quaternion.clone();
    rig.animationActions.greet.reset().play();
    rig.mixer.update(1.1);
    assert.ok(rig.animationActions.greet.isRunning(), 'captured waving action must be playable');
    assert.ok(rig.rightArm.quaternion.angleTo(rightArmBefore) > 0.01, 'captured waving must animate the upper arm');
    assert.ok(rig.rightArm.position.distanceTo(rightArmPositionBefore) > 0.0001, 'captured waving must animate shoulder offsets');
    assert.ok(rig.rightForearm.quaternion.angleTo(rightForearmBefore) > 0.01, 'captured waving must animate the forearm');
  } finally {
    disposeHumanRig(rig);
  }
});

test('dialogue text maps to weighted fallback mouth shapes', () => {
  assert.equal(sampleTextViseme('a', 0.05, 1), 'open');
  assert.equal(sampleTextViseme('i', 0.05, 1), 'wide');
  assert.equal(sampleTextViseme('you', 0.5, 1), 'round');
  assert.equal(sampleTextViseme('me', 0.05, 1), 'closed');
  assert.equal(sampleTextViseme('a', 1.1, 1), 'rest');
  assert.equal(sampleTextViseme('', 0.2, 1), 'rest');
  assert.equal(sampleTextViseme('...', 0.2, 1), 'rest');
});

test('speech boundary offsets sample mouth shapes within each spoken word', () => {
  assert.equal(sampleSpeechBoundaryViseme('hello there', 0, 0), 'rest');
  assert.equal(sampleSpeechBoundaryViseme('hello there', 0, 0.12), 'open');
  assert.equal(sampleSpeechBoundaryViseme('hello there', 6, 0), 'rest');
  assert.equal(sampleSpeechBoundaryViseme('hello there', 6, 0.16), 'open');
  assert.equal(sampleSpeechBoundaryViseme('hello there', 99, 0.2), 'rest');
});

test('every production humanoid rig contains a complete head-to-feet body on both NPC and protagonist variants', () => {
  const requiredSegments = [
    'spine', 'head',
    'leftLeg', 'rightLeg', 'leftCalf', 'rightCalf', 'leftFoot', 'rightFoot',
    'leftArm', 'rightArm', 'leftForearm', 'rightForearm',
  ];
  for (const isProtagonist of [false, true]) {
    const rig = createHumanRig({
      coatColor: 0x26313a,
      trouserColor: 0x17191e,
      isProtagonist,
    });
    try {
      // Every character segment must inherit the same hips transform. A prior
      // disconnected leg-root hierarchy let mocap move the upper body alone.
      assert.equal(rig.leftLeg.parent, rig.torso, 'left thigh must be parented to the shared hips bone');
      assert.equal(rig.rightLeg.parent, rig.torso, 'right thigh must be parented to the shared hips bone');
      assert.equal(rig.headBone.parent, rig.torso, 'head must remain on the same upper-body hierarchy');
      rig.root.updateMatrixWorld(true);
      const hipsBefore = rig.torso.getWorldPosition(new THREE.Vector3());
      const leftHipBefore = rig.leftLeg.getWorldPosition(new THREE.Vector3());
      const rightHipBefore = rig.rightLeg.getWorldPosition(new THREE.Vector3());
      assert.ok(Math.abs(leftHipBefore.y - hipsBefore.y) < 1e-5, 'left hip pivot must meet the shared pelvis height');
      assert.ok(Math.abs(rightHipBefore.y - hipsBefore.y) < 1e-5, 'right hip pivot must meet the shared pelvis height');

      // Moving the shared hips bone must carry both legs by the exact same delta.
      rig.torso.position.y += 0.08;
      rig.root.updateMatrixWorld(true);
      const hipsAfter = rig.torso.getWorldPosition(new THREE.Vector3());
      const leftHipAfter = rig.leftLeg.getWorldPosition(new THREE.Vector3());
      const rightHipAfter = rig.rightLeg.getWorldPosition(new THREE.Vector3());
      assert.ok(Math.abs((hipsAfter.y - hipsBefore.y) - (leftHipAfter.y - leftHipBefore.y)) < 1e-5);
      assert.ok(Math.abs((hipsAfter.y - hipsBefore.y) - (rightHipAfter.y - rightHipBefore.y)) < 1e-5);
      rig.torso.position.y = 0.88;
      rig.root.updateMatrixWorld(true);

      const torsoBoneIndex = rig.skeleton.bones.indexOf(rig.torso);
      for (const side of ['leftLeg', 'rightLeg']) {
        const legMesh = rig.skinnedMeshes.find((mesh) => mesh.userData.primaryBoneName === side);
        assert.ok(legMesh, `missing skinned geometry for ${side}`);
        const indices = legMesh!.geometry.getAttribute('skinIndex');
        const weights = legMesh!.geometry.getAttribute('skinWeight');
        let pelvisWeightedVertices = 0;
        for (let vertex = 0; vertex < weights.count; vertex++) {
          for (let slot = 0; slot < 4; slot++) {
            if (
              [indices.getX(vertex), indices.getY(vertex), indices.getZ(vertex), indices.getW(vertex)][slot] === torsoBoneIndex &&
              [weights.getX(vertex), weights.getY(vertex), weights.getZ(vertex), weights.getW(vertex)][slot] > 0.0001
            ) pelvisWeightedVertices++;
          }
        }
        assert.ok(pelvisWeightedVertices > 0, `${side} must have blended skin weights across the pelvis seam`);
      }

      const boneNames = new Set(rig.skeleton.bones.map((bone) => bone.name));
      for (const segment of requiredSegments) {
        assert.ok(boneNames.has(segment), `missing ${segment} bone`);
        assert.ok(
          rig.skinnedMeshes.some((mesh) => mesh.userData.primaryBoneName === segment),
          `missing visible geometry bound to ${segment}`
        );
      }
      assert.ok(rig.skinnedMeshes.length >= 20, 'complete body should contain torso, head, face, arm and leg meshes');
      for (const mesh of rig.skinnedMeshes) {
        const positions = mesh.geometry.getAttribute('position');
        const indices = mesh.geometry.getAttribute('skinIndex');
        const weights = mesh.geometry.getAttribute('skinWeight');
        assert.ok(positions && positions.count > 0, 'every body part must contain vertices');
        assert.ok(indices && weights, 'every body part must be attached to the full humanoid skeleton');
        assert.equal(indices.count, positions.count);
        assert.equal(weights.count, positions.count);
      }
    } finally {
      disposeHumanRig(rig);
    }
  }
});

test('humanoid bone rig blends locomotion, conversational gestures, gaze and facial speech', () => {
  const rig = createHumanRig({
    coatColor: 0x26313a,
    trouserColor: 0x17191e,
  });
  // Fix the procedural blink phase so expression assertions do not randomly overlap a blink.
  rig.blinkOffset = 0;

  assert.equal(rig.skeleton.bones.length, 12);
  assert.equal(rig.animationActions.transition.loop, THREE.LoopOnce);
  assert.equal(rig.animationActions.transition.getClip().duration, 0.58);
  assert.equal(rig.animationActions.sit.getClip().duration, 3.6);
  assert.equal(rig.animationActions.converse.getClip().duration, 3.2);
  assert.ok(rig.animationActions.converse.getClip().tracks.length >= 9);
  assert.ok(rig.skinnedMeshes.length > 0);
  assert.ok(rig.skinnedMeshes.every((mesh) => mesh.isSkinnedMesh));
  let blendedVertexCount = 0;
  let jointWeightedSegmentCount = 0;
  for (const mesh of rig.skinnedMeshes) {
    const indices = mesh.geometry.getAttribute('skinIndex');
    const weights = mesh.geometry.getAttribute('skinWeight');
    const positions = mesh.geometry.getAttribute('position');
    assert.ok(indices && weights);
    assert.equal(indices.count, positions.count);
    if (Number(mesh.userData.jointWeightedVertexCount) > 0) jointWeightedSegmentCount++;

    for (let vertex = 0; vertex < weights.count; vertex++) {
      const vertexWeights = [weights.getX(vertex), weights.getY(vertex), weights.getZ(vertex), weights.getW(vertex)];
      const total = vertexWeights.reduce((sum, weight) => sum + weight, 0);
      assert.ok(vertexWeights.every((weight) => Number.isFinite(weight) && weight >= 0));
      assert.ok(Math.abs(total - 1) < 0.0001);
      const usedInfluences = vertexWeights.filter((weight) => weight > 0.0001).length;
      if (usedInfluences > 1) blendedVertexCount++;
      for (let slot = 0; slot < 4; slot++) {
        if (vertexWeights[slot] > 0.0001) {
          const boneIndex = [indices.getX(vertex), indices.getY(vertex), indices.getZ(vertex), indices.getW(vertex)][slot];
          assert.ok(boneIndex < rig.skeleton.bones.length);
        }
      }
    }
  }
  assert.ok(blendedVertexCount > 0, 'joint regions must contain vertices weighted to multiple bones');
  assert.ok(jointWeightedSegmentCount >= 2, 'multiple articulated segments must receive joint blends');
  assert.ok(rig.leftCalf.isBone);
  assert.ok(rig.rightCalf.isBone);
  assert.ok(rig.leftForearm.isBone);
  assert.ok(rig.rightForearm.isBone);
  assert.ok(rig.eyeMeshes.length >= 2);
  assert.ok(rig.pupilMeshes.length >= 4);
  assert.ok(rig.mouthMesh);
  assert.ok(rig.jawMesh);

  updateHumanRigAnimation(rig, {
    state: 'transition',
    time: 0.1,
    deltaSeconds: 0.1,
  });
  assert.equal(rig.activeAnimation, 'transition');
  assert.ok(rig.animationActions.transition.isRunning(), 'the idle-to-locomotion transition must start');

  updateHumanRigAnimation(rig, {
    state: 'walk',
    time: 0.25,
    deltaSeconds: 0.25,
  });
  assert.equal(rig.activeAnimation, 'walk');
  assert.ok(rig.animationActions.walk.time > 0);
  assert.notEqual(rig.leftLeg.rotation.x, 0);

  updateHumanRigAnimation(rig, {
    state: 'converse',
    time: 0.8,
    deltaSeconds: 0.1,
    talkIntensity: 0.85,
    gazeYaw: 0.3,
    gazePitch: -0.12,
  });
  assert.equal(rig.activeAnimation, 'converse');
  assert.ok(rig.headBone.rotation.y > 0);
  assert.ok(rig.mouthMesh && rig.mouthMesh.scale.y > 1);
  assert.ok(rig.jawMesh && rig.jawMesh.rotation.x < 0);
  const speakingEyeScale = rig.eyeMeshes[0].scale.y;

  updateHumanRigAnimation(rig, {
    state: 'idle',
    time: 1.2,
    deltaSeconds: 0.1,
    expression: 'surprised',
  });
  assert.ok(rig.eyeMeshes[0].scale.y > speakingEyeScale);
  assert.ok(rig.browMeshes[0].position.y > 0.895);

  updateHumanRigAnimation(rig, {
    state: 'sit',
    time: 1.4,
    deltaSeconds: 0.1,
    expression: 'friendly',
  });
  assert.equal(rig.activeAnimation, 'sit');
  assert.ok(rig.browMeshes[0].rotation.z !== 0);
  disposeHumanRig(rig);
});

test('Settings clamping and save migration preserve AUTO, viewDistance, cloudy, and mist', () => {
  const migrated = migrateSavePayload({
    schemaVersion: '0.9.0',
    slotNumber: 2,
    regionId: 'england',
    chunkId: 'england-london-whitehall',
    position: { x: 1, y: 0, z: 2 },
    gameTimeMinutes: 720,
    weather: 'mist',
  });
  assert.ok(migrated);
  assert.equal(migrated.weather, 'mist');

  const s = loadLocalSettings();
  assert.ok(s.viewDistance >= 240 && s.viewDistance <= 850);
  assert.equal(typeof s.weatherEffectsEnabled, 'boolean');
  assert.equal(typeof s.antialiasing, 'boolean');
});
