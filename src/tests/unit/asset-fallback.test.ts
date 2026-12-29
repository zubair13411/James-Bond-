import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import {
  AssetPipeline,
  createProceduralFallbackObject,
  validateAssetManifestEntry,
  type AssetManifestEntry,
} from '../../game/assets/assetPipeline';

const makeEntry = (
  id: string,
  fallbackKind: AssetManifestEntry['fallbackKind'],
  url: string | null = null
): AssetManifestEntry => ({
  id,
  category:
    fallbackKind === 'sedan'
      ? 'vehicle'
      : fallbackKind === 'tree'
        ? 'vegetation'
        : fallbackKind === 'building'
          ? 'building'
          : 'prop',
  url,
  fallbackKind,
  provenance: {
    source: 'Unit-test procedural asset',
    author: 'Engine Asset System',
    license: 'PROCEDURAL-IN-ENGINE',
    verifiedOriginal: true,
  },
});

describe('procedural asset fallbacks', () => {
  const expectedMinimumMeshes: Array<[AssetManifestEntry['fallbackKind'], number]> = [
    ['lamp', 5],
    ['tree', 5],
    ['bench', 10],
    ['bollard', 4],
    ['sedan', 14],
    ['building', 5],
    ['hotel-room', 12],
    ['generic', 1],
  ];

  for (const [kind, minimumMeshes] of expectedMinimumMeshes) {
    it(`creates a bounded, multi-part ${kind} fallback`, () => {
      const object = createProceduralFallbackObject(makeEntry(`test-${kind}`, kind));
      let meshCount = 0;
      object.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) meshCount++;
      });
      object.updateMatrixWorld(true);

      const bounds = new THREE.Box3().setFromObject(object);
      assert.ok(meshCount >= minimumMeshes, `${kind} should contain multiple authored components`);
      assert.equal(bounds.isEmpty(), false);
      assert.ok(bounds.getSize(new THREE.Vector3()).length() > 0.1);
      assert.equal(object.userData.assetSource, 'procedural-fallback');

      object.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => material.dispose());
        }
      });
    });
  }

  it('rejects an unknown fallback kind in manifest validation', () => {
    const invalid = {
      ...makeEntry('invalid-kind', 'generic'),
      fallbackKind: 'mystery-prop',
    };
    assert.equal(validateAssetManifestEntry(invalid), false);
  });

  it('returns a useful procedural object when an imported GLB fails to load', async () => {
    const entry = makeEntry('broken-remote-model', 'sedan', 'https://assets.invalid/missing.glb');
    const pipeline = new AssetPipeline([entry], {
      maxRetries: 0,
      loaderFn: async () => {
        throw new Error('simulated CORS/network failure');
      },
    });

    const result = await pipeline.load(entry.id);
    let meshCount = 0;
    result.object.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) meshCount++;
    });

    assert.equal(result.source, 'procedural-fallback');
    assert.match(result.error ?? '', /simulated CORS\/network failure/);
    assert.ok(meshCount >= 14);

    let geometryDisposed = false;
    result.object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && !geometryDisposed) {
        mesh.geometry.addEventListener('dispose', () => {
          geometryDisposed = true;
        });
      }
    });
    pipeline.dispose();
    assert.equal(geometryDisposed, true, 'pipeline disposal should release tracked fallback geometry');
  });

  it('tracks and disposes manifest-native procedural models too', async () => {
    const pipeline = new AssetPipeline([makeEntry('native-bench', 'bench')]);
    const result = await pipeline.load('native-bench');
    let geometryDisposed = false;
    result.object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && !geometryDisposed) {
        mesh.geometry.addEventListener('dispose', () => {
          geometryDisposed = true;
        });
      }
    });
    pipeline.dispose();
    assert.equal(geometryDisposed, true);
  });
});
