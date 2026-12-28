import type { SaveSlotPayload } from '../../shared/types/atlas';
import {
  deleteLocalSave,
  loadLocalSaves,
  migrateSavePayload,
  persistLocalSave,
  SAVE_SCHEMA_VERSION,
  validateSavePayload,
} from '../state';

export type LocalStorageBackend = 'indexeddb' | 'localstorage';

export interface SaveStoreResult {
  ok: boolean;
  storage: LocalStorageBackend;
  saves: SaveSlotPayload[];
  corruptedCount: number;
  migratedCount: number;
  error?: string;
}

const DB_NAME = 'james_bond_saves_v1';
const DB_VERSION = 1;
const STORE_SAVES = 'saves';
const STORE_META = 'meta';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openSaveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB save store'));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SAVES)) {
        db.createObjectStore(STORE_SAVES, { keyPath: 'slotNumber' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

function readAllFromDb(db: IDBDatabase): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SAVES, 'readonly');
    const store = tx.objectStore(STORE_SAVES);
    const req = store.getAll();
    req.onerror = () => reject(req.error ?? new Error('Failed to read saves from IndexedDB'));
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
  });
}

function putToDb(db: IDBDatabase, record: SaveSlotPayload): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_SAVES, STORE_META], 'readwrite');
    tx.objectStore(STORE_SAVES).put(record);
    tx.objectStore(STORE_META).put({
      key: 'schemaVersion',
      value: SAVE_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
    });
    tx.onerror = () => reject(tx.error ?? new Error('Failed to write save to IndexedDB'));
    tx.oncomplete = () => resolve();
  });
}

function deleteFromDb(db: IDBDatabase, slotNumber: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SAVES, 'readwrite');
    tx.objectStore(STORE_SAVES).delete(slotNumber);
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete save from IndexedDB'));
    tx.oncomplete = () => resolve();
  });
}

/**
 * Loads structured saves from IndexedDB, automatically migrating any legacy
 * localStorage saves into IndexedDB and reporting corrupted/migrated entries.
 */
export async function loadAllLocalSavesAsync(): Promise<SaveStoreResult> {
  const legacySaves = loadLocalSaves();

  if (!hasIndexedDb()) {
    return {
      ok: true,
      storage: 'localstorage',
      saves: legacySaves,
      corruptedCount: 0,
      migratedCount: 0,
    };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openSaveDb();
    const rawEntries = await readAllFromDb(db);
    let corruptedCount = 0;
    let migratedCount = 0;
    const validMap = new Map<number, SaveSlotPayload>();

    for (const raw of rawEntries) {
      const migrated = migrateSavePayload(raw);
      const valid = migrated ? validateSavePayload(migrated) : null;
      if (valid) {
        if ((raw as { schemaVersion?: string } | null)?.schemaVersion !== valid.schemaVersion) {
          migratedCount++;
          await putToDb(db, valid);
        }
        validMap.set(valid.slotNumber, valid);
      } else {
        corruptedCount++;
      }
    }

    // One-time migration from legacy localStorage cache into IndexedDB
    for (const leg of legacySaves) {
      const existing = validMap.get(leg.slotNumber);
      if (!existing || leg.savedAt > existing.savedAt) {
        await putToDb(db, leg);
        validMap.set(leg.slotNumber, leg);
        migratedCount++;
      }
    }

    const sorted = Array.from(validMap.values()).sort((a, b) => a.slotNumber - b.slotNumber);
    return {
      ok: true,
      storage: 'indexeddb',
      saves: sorted,
      corruptedCount,
      migratedCount,
    };
  } catch (err) {
    return {
      ok: true,
      storage: 'localstorage',
      saves: legacySaves,
      corruptedCount: 0,
      migratedCount: 0,
      error: err instanceof Error ? err.message : 'IndexedDB read failed, using localStorage fallback',
    };
  } finally {
    db?.close();
  }
}

/**
 * Persists a validated save slot. Only returns ok=true AFTER the underlying
 * IndexedDB or localStorage write succeeds.
 */
export async function saveSlotAsync(slot: SaveSlotPayload): Promise<SaveStoreResult> {
  const valid = validateSavePayload(slot);
  if (!valid) {
    return {
      ok: false,
      storage: hasIndexedDb() ? 'indexeddb' : 'localstorage',
      saves: loadLocalSaves(),
      corruptedCount: 0,
      migratedCount: 0,
      error: 'Save payload failed schema validation',
    };
  }

  let db: IDBDatabase | null = null;
  if (hasIndexedDb()) {
    try {
      db = await openSaveDb();
      await putToDb(db, valid);
      // Keep localStorage mirror in sync for instant boot reads & fallback
      try {
        persistLocalSave(valid);
      } catch {
        // Non-fatal mirror error when IndexedDB succeeded
      }
      const rawEntries = await readAllFromDb(db);
      const saves = rawEntries
        .map((r) => validateSavePayload(migrateSavePayload(r)))
        .filter((x): x is SaveSlotPayload => x !== null)
        .sort((a, b) => a.slotNumber - b.slotNumber);
      return {
        ok: true,
        storage: 'indexeddb',
        saves,
        corruptedCount: 0,
        migratedCount: 0,
      };
    } catch (err) {
      // Fallback to localStorage only if write actually succeeds there
      try {
        const next = persistLocalSave(valid);
        return {
          ok: true,
          storage: 'localstorage',
          saves: next,
          corruptedCount: 0,
          migratedCount: 0,
          error: err instanceof Error ? err.message : undefined,
        };
      } catch (lsErr) {
        return {
          ok: false,
          storage: 'localstorage',
          saves: loadLocalSaves(),
          corruptedCount: 0,
          migratedCount: 0,
          error: lsErr instanceof Error ? lsErr.message : 'Unable to write save data',
        };
      }
    } finally {
      db?.close();
    }
  }

  try {
    const next = persistLocalSave(valid);
    return {
      ok: true,
      storage: 'localstorage',
      saves: next,
      corruptedCount: 0,
      migratedCount: 0,
    };
  } catch (err) {
    return {
      ok: false,
      storage: 'localstorage',
      saves: loadLocalSaves(),
      corruptedCount: 0,
      migratedCount: 0,
      error: err instanceof Error ? err.message : 'Unable to write save data',
    };
  }
}

export async function deleteSlotAsync(slotNumber: number): Promise<SaveStoreResult> {
  let db: IDBDatabase | null = null;
  if (hasIndexedDb()) {
    try {
      db = await openSaveDb();
      await deleteFromDb(db, slotNumber);
      try {
        deleteLocalSave(slotNumber);
      } catch {
        // Non-fatal mirror cleanup error
      }
      const rawEntries = await readAllFromDb(db);
      const saves = rawEntries
        .map((r) => validateSavePayload(migrateSavePayload(r)))
        .filter((x): x is SaveSlotPayload => x !== null)
        .sort((a, b) => a.slotNumber - b.slotNumber);
      return {
        ok: true,
        storage: 'indexeddb',
        saves,
        corruptedCount: 0,
        migratedCount: 0,
      };
    } catch (err) {
      return {
        ok: false,
        storage: 'indexeddb',
        saves: loadLocalSaves(),
        corruptedCount: 0,
        migratedCount: 0,
        error: err instanceof Error ? err.message : 'Failed to delete save slot',
      };
    } finally {
      db?.close();
    }
  }

  try {
    const next = deleteLocalSave(slotNumber);
    return {
      ok: true,
      storage: 'localstorage',
      saves: next,
      corruptedCount: 0,
      migratedCount: 0,
    };
  } catch (err) {
    return {
      ok: false,
      storage: 'localstorage',
      saves: loadLocalSaves(),
      corruptedCount: 0,
      migratedCount: 0,
      error: err instanceof Error ? err.message : 'Failed to delete save slot',
    };
  }
}
