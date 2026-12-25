import { ALL_STANDARD_TILES, type TileId } from '../engine/tiles';
import type { CalibratedTemplate } from './tileMatcher';

const DB_NAME = 'riichi_taku_vision_v1';
const STORE_NAME = 'tile_templates';
const FALLBACK_LS_KEY = 'riichi_taku_calibration_fallback_v1';

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          cachedDbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });
  return cachedDbPromise;
}

export async function loadCalibrationTemplates(): Promise<CalibratedTemplate[]> {
  const db = await openDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(FALLBACK_LS_KEY);
      return raw ? (JSON.parse(raw) as CalibratedTemplate[]) : [];
    } catch {
      return [];
    }
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as CalibratedTemplate[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCalibrationTemplate(template: CalibratedTemplate): Promise<void> {
  const db = await openDb();
  if (!db) {
    const existing = await loadCalibrationTemplates();
    const next = [...existing.filter((t) => t.id !== template.id), template];
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(next));
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(template);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCalibrationTemplate(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const existing = await loadCalibrationTemplates();
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(existing.filter((t) => t.id !== id)));
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteTemplatesForTile(tile: TileId): Promise<void> {
  const all = await loadCalibrationTemplates();
  const targets = all.filter((t) => t.tile === tile);
  for (const t of targets) {
    await deleteCalibrationTemplate(t.id);
  }
}

export async function clearAllCalibrationTemplates(): Promise<void> {
  const db = await openDb();
  if (!db) {
    localStorage.removeItem(FALLBACK_LS_KEY);
    return;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export interface CalibrationPackExport {
  version: 1;
  app: 'riichi-taku';
  exportedAt: number;
  templates: CalibratedTemplate[];
}

export function exportCalibrationPack(templates: readonly CalibratedTemplate[]): string {
  const payload: CalibrationPackExport = {
    version: 1,
    app: 'riichi-taku',
    exportedAt: Date.now(),
    templates: [...templates],
  };
  return JSON.stringify(payload);
}

export async function importCalibrationPack(jsonText: string): Promise<CalibratedTemplate[]> {
  const parsed = JSON.parse(jsonText) as Partial<CalibrationPackExport>;
  if (!parsed || parsed.app !== 'riichi-taku' || !Array.isArray(parsed.templates)) {
    throw new Error('Invalid Riichi Taku calibration pack file.');
  }

  const validTemplates = parsed.templates.filter(
    (t): t is CalibratedTemplate =>
      Boolean(
        t &&
          typeof t.id === 'string' &&
          typeof t.tile === 'string' &&
          t.descriptor &&
          Array.isArray(t.descriptor.lumaGrid)
      )
  );

  for (const tmpl of validTemplates) {
    await saveCalibrationTemplate(tmpl);
  }
  return loadCalibrationTemplates();
}

export interface CalibrationStats {
  totalSamples: number;
  uniqueStandardTiles: number;
  uniqueAkaTiles: number;
  coveragePercent: number;
  approxStorageKB: number;
}

export function getCalibrationStats(templates: readonly CalibratedTemplate[]): CalibrationStats {
  const standardSet = new Set<TileId>();
  const akaSet = new Set<TileId>();
  const stdLookup = new Set<TileId>(ALL_STANDARD_TILES);

  for (const t of templates) {
    if (stdLookup.has(t.tile)) standardSet.add(t.tile);
    else akaSet.add(t.tile);
  }

  const approxBytes = templates.reduce(
    (acc, t) => acc + 3200 + (t.thumbnailDataUrl?.length ?? 0),
    0
  );

  return {
    totalSamples: templates.length,
    uniqueStandardTiles: standardSet.size,
    uniqueAkaTiles: akaSet.size,
    coveragePercent: Math.round((standardSet.size / 34) * 100),
    approxStorageKB: Math.round(approxBytes / 1024),
  };
}
