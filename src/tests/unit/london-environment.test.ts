import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import type { OsmRoad } from '../../shared/types/atlas';
import { latLonToLocal } from '../../geospatial/transforms';
import {
  buildLondonEnvironment,
  isLondonShowcaseLocation,
  LONDON_THAMES_CENTERLINE,
} from '../../game/world/londonEnvironment';

describe('London showcase environment', () => {
  const origin = { lat: 51.504, lon: -0.126 };

  it('only activates for London / Westminster districts in England', () => {
    assert.equal(isLondonShowcaseLocation('London', 'england-london-whitehall', 'england'), true);
    assert.equal(isLondonShowcaseLocation('Edinburgh', 'scotland-edinburgh-oldtown', 'scotland'), false);
    assert.equal(isLondonShowcaseLocation('York', 'england-york-ouse', 'england'), false);
  });

  it('builds the named London landmark, river and transport scene in the active floating origin', () => {
    const trafalgar = latLonToLocal(51.508, -0.1281, origin.lat, origin.lon);
    const roads = [{
      id: 'test-trafalgar-road',
      osmId: 1001,
      name: 'Test Road',
      highway: 'primary',
      width: 12,
      surface: 'asphalt',
      coordinates: [],
      points: [
        [trafalgar.x - 120, trafalgar.z],
        [trafalgar.x + 120, trafalgar.z],
      ],
    }] as unknown as OsmRoad[];

    const environment = buildLondonEnvironment({
      cityName: 'London',
      chunkId: 'england-london-whitehall',
      regionId: 'england',
      originLat: origin.lat,
      originLon: origin.lon,
      roads,
    });

    assert.ok(environment);
    assert.ok(environment.group.getObjectByName('elizabeth-tower'));
    assert.ok(environment.group.getObjectByName('palace-of-westminster'));
    assert.ok(environment.group.getObjectByName('westminster-abbey'));
    assert.ok(environment.group.getObjectByName('london-eye'));
    assert.ok(environment.group.getObjectByName('nelsons-column'));
    assert.ok(environment.group.getObjectByName('national-gallery'));
    assert.ok(environment.group.getObjectByName('westminster-bridge'));
    assert.ok(environment.group.getObjectByName('buckingham-palace'));
    assert.ok(environment.group.getObjectByName('tower-bridge'));
    assert.ok(environment.group.getObjectByName('mi6-headquarters'));
    assert.ok(environment.group.getObjectByName('thames-river'));
    assert.ok(environment.group.getObjectByName('thames-river-bus-west'));
    assert.ok(environment.group.getObjectByName('london-double-decker-bus'));

    let pbrMappedMeshes = 0;
    environment.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (materials.some((material) => {
        const physical = material as THREE.MeshPhysicalMaterial;
        return (
          physical.map instanceof THREE.DataTexture &&
          physical.normalMap instanceof THREE.DataTexture &&
          physical.roughnessMap instanceof THREE.DataTexture
        );
      })) {
        pbrMappedMeshes++;
      }
    });
    assert.ok(pbrMappedMeshes > 0, 'London landmark meshes should use procedural PBR maps');

    const pbrMaterials: THREE.MeshPhysicalMaterial[] = [];
    environment.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const physical = material as THREE.MeshPhysicalMaterial;
        if (
          physical.map instanceof THREE.DataTexture &&
          physical.normalMap instanceof THREE.DataTexture &&
          physical.roughnessMap instanceof THREE.DataTexture
        ) pbrMaterials.push(physical);
      }
    });
    assert.ok(pbrMaterials.some((material) => material.map!.repeat.x >= 20));
    assert.ok(pbrMaterials.some((material) => material.map!.repeat.x <= 12));
    assert.ok(pbrMaterials.every((material) => material.normalMap!.repeat.equals(material.map!.repeat)));
    assert.ok(pbrMaterials.every((material) => material.roughnessMap!.repeat.equals(material.map!.repeat)));

    const river = environment.group.getObjectByName('thames-river') as THREE.Mesh;
    assert.ok(river?.isMesh);
    const riverMaterial = river.material as THREE.MeshPhysicalMaterial;
    assert.ok(riverMaterial.normalMap instanceof THREE.DataTexture, 'Thames water should use a generated tiled normal map');
    assert.ok(riverMaterial.normalMap.repeat.x >= 7 && riverMaterial.normalMap.repeat.y >= 7);
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\\n#include <begin_vertex>',
      fragmentShader: '',
    };
    riverMaterial.onBeforeCompile(shader as never, {} as never);
    assert.ok(shader.uniforms.uLondonRiverTime, 'Thames shader should bind its animation clock uniform');
    assert.match(
      shader.vertexShader,
      /#include <common>\\n?uniform float uLondonRiverTime;/,
      'Thames shader must declare its wave-time uniform on a separate GLSL line',
    );
    assert.match(shader.vertexShader, /thamesLongWave/, 'Thames vertex shader should retain wave displacement');
    let waterTextureDisposed = false;
    riverMaterial.normalMap.addEventListener('dispose', () => {
      waterTextureDisposed = true;
    });
    environment.dispose();
    assert.equal(waterTextureDisposed, true, 'London water texture must be released on scene disposal');
  });

  it('keeps the authored Thames ribbon aligned with the central London bridge corridor', () => {
    const environment = buildLondonEnvironment({
      cityName: 'London',
      chunkId: 'england-london-whitehall',
      regionId: 'england',
      originLat: origin.lat,
      originLon: origin.lon,
      roads: [],
    });
    assert.ok(environment);
    const river = environment.group.getObjectByName('thames-river') as THREE.Mesh;
    assert.ok(river?.isMesh);
    const positions = river.geometry.getAttribute('position');
    assert.ok(positions);
    const centrelineMidpoints: Array<[number, number]> = [];
    for (let index = 0; index + 1 < positions.count; index += 2) {
      centrelineMidpoints.push([
        (positions.getX(index) + positions.getX(index + 1)) * 0.5,
        (positions.getZ(index) + positions.getZ(index + 1)) * 0.5,
      ]);
    }
    for (const [lat, lon] of LONDON_THAMES_CENTERLINE) {
      const expected = latLonToLocal(lat, lon, origin.lat, origin.lon);
      const nearestDistance = Math.min(...centrelineMidpoints.map(([x, z]) =>
        Math.hypot(x - expected.x, z - expected.z)
      ));
      assert.ok(nearestDistance < 0.05, `Thames mesh should pass through reference crossing ${lat}, ${lon}`);
    }
    const upstream = LONDON_THAMES_CENTERLINE[0];
    const downstream = LONDON_THAMES_CENTERLINE[LONDON_THAMES_CENTERLINE.length - 1];
    assert.ok(downstream[1] > upstream[1], 'Thames ribbon should progress eastward toward Tower Bridge');
    environment.dispose();
  });

  it('replaces the procedural London bus with a cloned high-detail model and preserves its route animation', () => {
    const trafalgar = latLonToLocal(51.508, -0.1281, origin.lat, origin.lon);
    const roads = [{
      id: 'test-bus-road',
      osmId: 1003,
      name: 'Test Bus Road',
      highway: 'primary',
      width: 12,
      surface: 'asphalt',
      coordinates: [],
      points: [
        [trafalgar.x - 120, trafalgar.z],
        [trafalgar.x + 120, trafalgar.z],
      ],
    }] as unknown as OsmRoad[];
    const environment = buildLondonEnvironment({
      cityName: 'London',
      chunkId: 'england-london-bus-replacement',
      regionId: 'england',
      originLat: origin.lat,
      originLon: origin.lon,
      roads,
    });
    assert.ok(environment);
    const bus = environment.group.getObjectByName('london-double-decker-bus') as THREE.Group;
    assert.ok(bus?.isGroup);
    const template = new THREE.Group();
    template.name = 'test-high-detail-double-decker-template';
    const templateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2.55, 4.3, 11.7),
      new THREE.MeshStandardMaterial({ color: 0x9b1820 })
    );
    template.add(templateMesh);
    assert.equal(environment.replaceBusModel(template), true);
    assert.ok(bus.getObjectByName('high-detail-london-double-decker-bus'));
    assert.equal(bus.children.length, 1, 'procedural bus primitives should be replaced, not layered underneath');
    assert.notEqual(bus.children[0], template, 'runtime should mount an independent model clone');
    const replacementMesh = bus.children[0].getObjectByProperty('type', 'Mesh') as THREE.Mesh;
    assert.ok(replacementMesh?.isMesh);
    assert.notEqual(replacementMesh.geometry, templateMesh.geometry,
      'live route geometry must be independent from the cached GLB template');
    const before = bus.position.clone();
    environment.update(1);
    assert.ok(bus.position.distanceTo(before) > 0.1, 'the replacement model root should continue following the moving route');
    environment.dispose();
  });

  it('declines a high-detail bus replacement when the active road chunk has no bus route', () => {
    const environment = buildLondonEnvironment({
      cityName: 'London',
      chunkId: 'england-london-no-road',
      regionId: 'england',
      originLat: origin.lat,
      originLon: origin.lon,
      roads: [],
    });
    assert.ok(environment);
    assert.equal(environment.replaceBusModel(new THREE.Group()), false);
    environment.dispose();
  });

  it('animates the Ferris wheel, river traffic and road bus without recreating the scene', () => {
    const trafalgar = latLonToLocal(51.508, -0.1281, origin.lat, origin.lon);
    const roads = [{
      id: 'test-trafalgar-road',
      osmId: 1002,
      name: 'Test Road',
      highway: 'secondary',
      width: 10,
      surface: 'asphalt',
      coordinates: [],
      points: [
        [trafalgar.x - 120, trafalgar.z],
        [trafalgar.x + 120, trafalgar.z],
      ],
    }] as unknown as OsmRoad[];

    const environment = buildLondonEnvironment({
      cityName: 'London',
      chunkId: 'england-london-trafalgar',
      regionId: 'england',
      originLat: origin.lat,
      originLon: origin.lon,
      roads,
    });
    assert.ok(environment);

    const wheel = environment.group.getObjectByName('london-eye-rotor');
    const boat = environment.group.getObjectByName('thames-river-bus-west');
    const bus = environment.group.getObjectByName('london-double-decker-bus');
    assert.ok(wheel && boat && bus);

    const wheelBefore = wheel.rotation.z;
    const boatBefore = boat.position.clone();
    const busBefore = bus.position.clone();
    const river = environment.group.getObjectByName('thames-river') as THREE.Mesh;
    const riverNormal = (river.material as THREE.MeshPhysicalMaterial).normalMap!;
    const riverNormalOffsetBefore = riverNormal.offset.clone();
    environment.update(1);

    assert.notEqual(wheel.rotation.z, wheelBefore);
    assert.ok(
      riverNormal.offset.distanceTo(riverNormalOffsetBefore) > 0,
      'Thames normal-map flow should animate with the London scene'
    );
    assert.ok(boat.position.distanceTo(boatBefore) > 0.1);
    assert.ok(bus.position.distanceTo(busBefore) > 0.1);
    environment.dispose();
  });

  it('does not create London assets for a non-London chunk', () => {
    const environment = buildLondonEnvironment({
      cityName: 'Edinburgh',
      chunkId: 'scotland-edinburgh-oldtown',
      regionId: 'scotland',
      originLat: 55.95,
      originLon: -3.187,
      roads: [],
    });
    assert.equal(environment, null);
  });
});
