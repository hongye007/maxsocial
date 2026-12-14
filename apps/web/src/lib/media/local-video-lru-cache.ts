export type LocalCachedVideoRecord = {
  key: string;
  blob: Blob;
  filename: string;
  coverUrl?: string;
  byteSize: number;
  lastAccessedAt: number;
  updatedAt: number;
};

export type LocalCachedVideoMeta = {
  key: string;
  byteSize: number;
  lastAccessedAt: number;
};

export const LOCAL_VIDEO_CACHE_MAX_BYTES = 1024 * 1024 * 1024; // 1 GiB
export const LOCAL_VIDEO_CACHE_MAX_ENTRIES = 60;
const MAX_SINGLE_ENTRY_BYTES = 300 * 1024 * 1024; // 300 MiB

const DB_NAME = 'maxsocial-local-video-lru';
const DB_VERSION = 1;
const STORE_NAME = 'videos';

/**
 * Pure LRU eviction planner: given existing cache entries (excluding or including `incomingKey`),
 * returns the keys that must be evicted (oldest `lastAccessedAt` first) so that inserting
 * `incomingBytes` fits within `maxBytes` and `maxEntries`.
 */
export function selectLruEvictionKeys(
  entries: readonly LocalCachedVideoMeta[],
  incomingKey: string,
  incomingBytes: number,
  maxBytes: number = LOCAL_VIDEO_CACHE_MAX_BYTES,
  maxEntries: number = LOCAL_VIDEO_CACHE_MAX_ENTRIES
): string[] {
  const remaining = entries
    .filter((entry) => entry.key !== incomingKey)
    .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

  let totalBytes = remaining.reduce((sum, entry) => sum + Math.max(0, entry.byteSize), 0);
  let totalCount = remaining.length;
  const toEvict: string[] = [];

  for (const entry of remaining) {
    const overBytes = totalBytes + incomingBytes > maxBytes;
    const overCount = totalCount + 1 > maxEntries;
    if (!overBytes && !overCount) break;
    toEvict.push(entry.key);
    totalBytes -= Math.max(0, entry.byteSize);
    totalCount -= 1;
  }

  return toEvict;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

async function listAllMeta(db: IDBDatabase): Promise<LocalCachedVideoMeta[]> {
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);
  const all = (await idbRequest(store.getAll())) as LocalCachedVideoRecord[];
  return all.map((item) => ({
    key: item.key,
    byteSize: item.byteSize ?? item.blob?.size ?? 0,
    lastAccessedAt: item.lastAccessedAt ?? item.updatedAt ?? 0
  }));
}

export async function getCachedLocalVideo(
  key: string
): Promise<{ blob: Blob; filename: string; coverUrl?: string } | null> {
  const db = await openCacheDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const existing = (await idbRequest(store.get(key))) as LocalCachedVideoRecord | undefined;
    if (!existing || !(existing.blob instanceof Blob) || existing.blob.size === 0) {
      return null;
    }
    const touched: LocalCachedVideoRecord = {
      ...existing,
      lastAccessedAt: Date.now()
    };
    store.put(touched);
    await idbTransactionDone(tx).catch(() => undefined);
    return {
      blob: existing.blob,
      filename: existing.filename,
      coverUrl: existing.coverUrl
    };
  } catch {
    return null;
  }
}

export async function putCachedLocalVideo(
  key: string,
  value: { blob: Blob; filename: string; coverUrl?: string }
): Promise<boolean> {
  const byteSize = value.blob.size;
  if (byteSize <= 0 || byteSize > MAX_SINGLE_ENTRY_BYTES) return false;

  const db = await openCacheDb();
  if (!db) return false;

  const now = Date.now();
  const record: LocalCachedVideoRecord = {
    key,
    blob: value.blob,
    filename: value.filename,
    coverUrl: value.coverUrl,
    byteSize,
    lastAccessedAt: now,
    updatedAt: now
  };

  const writeWithEviction = async (evictKeys: string[]) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const evictKey of evictKeys) {
      store.delete(evictKey);
    }
    store.put(record);
    await idbTransactionDone(tx);
  };

  try {
    const meta = await listAllMeta(db);
    const evictKeys = selectLruEvictionKeys(meta, key, byteSize);
    await writeWithEviction(evictKeys);
    return true;
  } catch (caught) {
    // On QuotaExceededError, aggressively evict oldest half and retry once
    const isQuotaError =
      caught instanceof DOMException &&
      (caught.name === 'QuotaExceededError' || caught.code === 22);
    if (!isQuotaError) return false;
    try {
      const meta = (await listAllMeta(db))
        .filter((entry) => entry.key !== key)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
      const halfCount = Math.max(1, Math.ceil(meta.length / 2));
      const aggressiveEvict = meta.slice(0, halfCount).map((entry) => entry.key);
      await writeWithEviction(aggressiveEvict);
      return true;
    } catch {
      return false;
    }
  }
}

export async function deleteCachedLocalVideo(key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    await idbTransactionDone(tx);
  } catch {
    // ignore cleanup failures
  }
}
