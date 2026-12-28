import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_SETTINGS,
  deleteLocalSave,
  formatKeyCode,
  loadLocalSaves,
  loadLocalSettings,
  migrateSavePayload,
  persistLocalSave,
  SAVE_SCHEMA_VERSION,
  validateSavePayload,
} from '../../game/state';
import { deleteSlotAsync, loadAllLocalSavesAsync, saveSlotAsync } from '../../game/persistence/saveStore';
import { UnifiedInputManager } from '../../game/input/inputManager';
import type { SaveSlotPayload } from '../../shared/types/atlas';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return store;
}

function makeSampleSave(slotNumber: number, x = 12.5, z = -18.2): SaveSlotPayload {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    slotNumber,
    label: 'Whitehall, London',
    savedAt: '2026-12-28T03:00:00.000Z',
    regionId: 'england',
    chunkId: 'england-london-whitehall',
    position: { x, y: 0, z },
    yaw: 1.25,
    pitch: 0.1,
    cameraMode: 'first-person',
    interiorBuildingId: null,
    gameTimeMinutes: 900,
    weather: 'rain',
    discoveredBuildingIds: ['b-1'],
    missions: [],
    journal: [],
    bookmarks: [],
    npcMemory: {
      'npc-1': { encounters: 2, trustScore: 3, notes: ['Met in Whitehall'] },
    },
  };
}

test('migrateSavePayload upgrades 0.9.0 records and rejects corrupted payloads', () => {
  assert.equal(migrateSavePayload(null), null);
  assert.equal(migrateSavePayload({ schemaVersion: '0.1.0' }), null);
  assert.equal(
    migrateSavePayload({
      schemaVersion: '0.9.0',
      slotNumber: 2,
      regionId: 'england',
      chunkId: 'england-london-whitehall',
      position: { x: Number.NaN, z: 4 },
    }),
    null
  );

  const migrated = migrateSavePayload({
    schemaVersion: '0.9.0',
    slotNumber: 2,
    regionId: 'scotland',
    chunkId: 'scotland-edinburgh-oldtown',
    position: { x: 4, z: -8 },
  });
  assert.ok(migrated);
  assert.equal(migrated.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(migrated.slotNumber, 2);
  assert.equal(migrated.position.y, 0);
  assert.equal(migrated.cameraMode, 'third-person');
  assert.deepEqual(migrated.npcMemory, {});
  assert.ok(validateSavePayload(migrated));
});

test('local save CRUD persists, updates, and deletes slots honestly', async () => {
  installMemoryLocalStorage();

  const saved1 = await saveSlotAsync(makeSampleSave(1, 5, -10));
  assert.equal(saved1.ok, true);
  assert.equal(saved1.saves.length, 1);
  assert.equal(saved1.saves[0].position.x, 5);

  const updated1 = await saveSlotAsync(makeSampleSave(1, 22, -33));
  assert.equal(updated1.ok, true);
  assert.equal(updated1.saves.length, 1);
  assert.equal(updated1.saves[0].position.x, 22);
  assert.equal(updated1.saves[0].npcMemory['npc-1'].encounters, 2);

  const saved2 = await saveSlotAsync(makeSampleSave(2, -14, 9));
  assert.equal(saved2.ok, true);
  assert.equal(saved2.saves.length, 2);

  const loaded = await loadAllLocalSavesAsync();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.saves.length, 2);

  const deleted = await deleteSlotAsync(1);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.saves.length, 1);
  assert.equal(deleted.saves[0].slotNumber, 2);

  // Sync helper sanity
  persistLocalSave(makeSampleSave(3, 1, 2));
  assert.equal(loadLocalSaves().length, 2);
  deleteLocalSave(3);
  assert.equal(loadLocalSaves().length, 1);
});

test('settings loader clamps out-of-range values and preserves nested defaults', () => {
  const store = installMemoryLocalStorage();
  store.set(
    'project_atlas_settings_v1',
    JSON.stringify({
      renderScale: 9.0,
      mouseSensitivity: -5.0,
      gamepadDeadzone: 0.99,
      keyBindings: { interact: 'KeyF' },
      audio: { master: 0.5 },
    })
  );
  const loaded = loadLocalSettings();
  assert.equal(loaded.renderScale, 1.5);
  assert.equal(loaded.mouseSensitivity, 0.2);
  assert.equal(loaded.gamepadDeadzone, 0.45);
  assert.equal(loaded.keyBindings.interact, 'KeyF');
  assert.equal(loaded.keyBindings.forward, DEFAULT_KEY_BINDINGS.forward);
  assert.equal(loaded.audio.master, 0.5);
  assert.equal(loaded.audio.music, DEFAULT_SETTINGS.audio.music);
  assert.equal(formatKeyCode('KeyF'), 'F');
  assert.equal(formatKeyCode('ShiftLeft'), 'Shift');
});

test('UnifiedInputManager binds, polls rebindable keys, fires actions, and cleans up listeners', () => {
  const listeners = new Map<string, Set<EventListener>>();
  const makeTarget = () => ({
    addEventListener(type: string, cb: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener(type: string, cb: EventListener) {
      listeners.get(type)?.delete(cb);
    },
  });

  const fakeWin = makeTarget();
  const fakeEl = makeTarget();
  const prevWin = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'window', { value: fakeWin, configurable: true, writable: true });

  let interacted = 0;
  let jumped = 0;
  const input = new UnifiedInputManager(
    fakeEl as unknown as HTMLElement,
    {
      keyBindings: { ...DEFAULT_KEY_BINDINGS, interact: 'KeyF' },
      mouseSensitivity: 1.0,
      gamepadSensitivity: 1.0,
      gamepadDeadzone: 0.16,
      invertY: false,
    },
    {
      onInteract: () => interacted++,
      onCameraToggle: () => {},
      onMapToggle: () => {},
      onPauseToggle: () => {},
      onJump: () => jumped++,
    }
  );

  try {
    input.setActive(true);
    const dispatchWin = (type: string, evt: Record<string, unknown>) => {
      for (const cb of listeners.get(type) ?? []) {
        cb(evt as unknown as Event);
      }
    };

    dispatchWin('keydown', { code: 'KeyW', repeat: false, target: null, preventDefault() {} });
    dispatchWin('keydown', { code: 'KeyF', repeat: false, target: null, preventDefault() {} });
    dispatchWin('keydown', { code: 'Space', repeat: false, target: null, preventDefault() {} });

    const frame = input.pollFrame(0.016);
    assert.equal(frame.moveForward, 1);
    assert.equal(interacted, 1);
    assert.equal(jumped, 1);

    dispatchWin('keyup', { code: 'KeyW' });
    assert.equal(input.pollFrame(0.016).moveForward, 0);

    input.dispose();
    dispatchWin('keydown', { code: 'KeyF', repeat: false, target: null, preventDefault() {} });
    assert.equal(interacted, 1, 'no action should fire after dispose()');
  } finally {
    input.dispose();
    Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true, writable: true });
  }
});
