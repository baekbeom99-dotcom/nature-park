import type {
  BiomeId,
  CreatureRecord,
  CreatureRepository,
  CreatureSource,
  RepoSyncEvent,
} from '../types/world';

const DEFAULT_DB_NAME = 'nature-park-db';
const DB_VERSION = 1;
const CREATURES_STORE = 'creatures';
const BLOBS_STORE = 'blobs';

interface StoredBlobEntry {
  bytes: Uint8Array;
  mimeType: string;
}

export interface LocalCreatureRepositoryOptions {
  dbName?: string;
}

function cloneRecord(record: CreatureRecord): CreatureRecord {
  return {
    ...record,
    textureRef: { ...record.textureRef },
  };
}

async function blobToStoredEntry(blob: Blob): Promise<StoredBlobEntry> {
  const mimeType = blob.type || 'image/png';
  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer();
    return { bytes: new Uint8Array(buffer), mimeType };
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(blob);
  });
  return { bytes: new Uint8Array(buffer), mimeType };
}

function storedEntryToUrl(entry: StoredBlobEntry): { url: string; revocable: boolean } {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const copy = new Uint8Array(entry.bytes.byteLength);
    copy.set(entry.bytes);
    const blob = new Blob([copy], { type: entry.mimeType });
    return { url: URL.createObjectURL(blob), revocable: true };
  }
  // Fallback for test environments (e.g., jsdom without URL.createObjectURL)
  let binary = '';
  for (let i = 0; i < entry.bytes.length; i += 1) {
    binary += String.fromCharCode(entry.bytes[i]);
  }
  const base64 = typeof btoa === 'function' ? btoa(binary) : '';
  return { url: `data:${entry.mimeType};base64,${base64}`, revocable: false };
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class LocalCreatureRepository implements CreatureRepository {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly listeners = new Set<(evt: RepoSyncEvent) => void>();
  private readonly objectUrlCache = new Map<string, { url: string; revocable: boolean }>();

  constructor(options?: LocalCreatureRepositoryOptions) {
    this.dbName = options?.dbName ?? DEFAULT_DB_NAME;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CREATURES_STORE)) {
          const store = db.createObjectStore(CREATURES_STORE, { keyPath: 'id' });
          store.createIndex('biomeId', 'biomeId', { unique: false });
          store.createIndex('visibility', 'visibility', { unique: false });
          store.createIndex('source', 'source', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(BLOBS_STORE)) {
          db.createObjectStore(BLOBS_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error(`Failed to open IndexedDB: ${this.dbName}`));
      };
    });
    return this.dbPromise;
  }

  private emit(evt: RepoSyncEvent): void {
    for (const listener of this.listeners) {
      listener(evt);
    }
  }

  private revokeCachedKey(blobKey: string): void {
    const cached = this.objectUrlCache.get(blobKey);
    if (!cached) return;
    if (cached.revocable && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(cached.url);
    }
    this.objectUrlCache.delete(blobKey);
  }

  async list(filter?: {
    biomeId?: BiomeId;
    visibility?: 'active' | 'archived';
    source?: CreatureSource;
  }): Promise<CreatureRecord[]> {
    const db = await this.openDb();
    const tx = db.transaction(CREATURES_STORE, 'readonly');
    const store = tx.objectStore(CREATURES_STORE);
    const all = await reqToPromise<CreatureRecord[]>(store.getAll());
    await txDone(tx);

    return all
      .filter((rec) => {
        if (filter?.biomeId !== undefined && rec.biomeId !== filter.biomeId) return false;
        if (filter?.visibility !== undefined && rec.visibility !== filter.visibility) return false;
        if (filter?.source !== undefined && rec.source !== filter.source) return false;
        return true;
      })
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map(cloneRecord);
  }

  async save(
    record: CreatureRecord,
    blobs?: { texture: Blob; thumb?: Blob },
  ): Promise<CreatureRecord> {
    const db = await this.openDb();
    const nextRecord = cloneRecord(record);

    let textureEntry: { key: string; data: StoredBlobEntry } | null = null;
    let thumbEntry: { key: string; data: StoredBlobEntry } | null = null;

    if (blobs?.texture) {
      const blobKey =
        nextRecord.textureRef.kind === 'local-blob'
          ? nextRecord.textureRef.blobKey
          : `tex:${nextRecord.id}`;
      const existingThumbKey =
        nextRecord.textureRef.kind === 'local-blob'
          ? nextRecord.textureRef.thumbBlobKey
          : undefined;
      const thumbBlobKey = blobs.thumb ? (existingThumbKey ?? `thumb:${nextRecord.id}`) : existingThumbKey;

      textureEntry = {
        key: blobKey,
        data: await blobToStoredEntry(blobs.texture),
      };

      if (blobs.thumb && thumbBlobKey) {
        thumbEntry = {
          key: thumbBlobKey,
          data: await blobToStoredEntry(blobs.thumb),
        };
      }

      nextRecord.textureRef = thumbBlobKey
        ? { kind: 'local-blob', blobKey, thumbBlobKey }
        : { kind: 'local-blob', blobKey };
    }

    const tx = db.transaction([CREATURES_STORE, BLOBS_STORE], 'readwrite');
    const creaturesStore = tx.objectStore(CREATURES_STORE);
    const blobsStore = tx.objectStore(BLOBS_STORE);

    const prevRecord = await reqToPromise<CreatureRecord | undefined>(
      creaturesStore.get(nextRecord.id),
    );

    if (textureEntry) {
      blobsStore.put(textureEntry.data, textureEntry.key);
      this.revokeCachedKey(textureEntry.key);
    }
    if (thumbEntry) {
      blobsStore.put(thumbEntry.data, thumbEntry.key);
      this.revokeCachedKey(thumbEntry.key);
    }

    // Clean up superseded blob keys if previous record pointed to different local blobs
    if (prevRecord && prevRecord.textureRef.kind === 'local-blob') {
      const nextBlobKey =
        nextRecord.textureRef.kind === 'local-blob' ? nextRecord.textureRef.blobKey : null;
      const nextThumbKey =
        nextRecord.textureRef.kind === 'local-blob'
          ? (nextRecord.textureRef.thumbBlobKey ?? null)
          : null;

      if (prevRecord.textureRef.blobKey !== nextBlobKey) {
        blobsStore.delete(prevRecord.textureRef.blobKey);
        this.revokeCachedKey(prevRecord.textureRef.blobKey);
      }
      if (prevRecord.textureRef.thumbBlobKey && prevRecord.textureRef.thumbBlobKey !== nextThumbKey) {
        blobsStore.delete(prevRecord.textureRef.thumbBlobKey);
        this.revokeCachedKey(prevRecord.textureRef.thumbBlobKey);
      }
    }

    creaturesStore.put(nextRecord);
    await txDone(tx);

    this.emit({ type: prevRecord ? 'updated' : 'saved', id: nextRecord.id });
    return cloneRecord(nextRecord);
  }

  async updateVisibility(ids: string[], visibility: 'active' | 'archived'): Promise<void> {
    if (ids.length === 0) return;
    const db = await this.openDb();
    const tx = db.transaction(CREATURES_STORE, 'readwrite');
    const store = tx.objectStore(CREATURES_STORE);
    const updatedIds: string[] = [];

    for (const id of ids) {
      const existing = await reqToPromise<CreatureRecord | undefined>(store.get(id));
      if (existing) {
        const updated: CreatureRecord = { ...existing, visibility };
        store.put(updated);
        updatedIds.push(id);
      }
    }

    await txDone(tx);

    for (const id of updatedIds) {
      this.emit({ type: 'updated', id });
    }
  }

  async remove(id: string): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction([CREATURES_STORE, BLOBS_STORE], 'readwrite');
    const creaturesStore = tx.objectStore(CREATURES_STORE);
    const blobsStore = tx.objectStore(BLOBS_STORE);

    const existing = await reqToPromise<CreatureRecord | undefined>(creaturesStore.get(id));
    if (!existing) {
      await txDone(tx);
      return;
    }

    creaturesStore.delete(id);

    if (existing.textureRef.kind === 'local-blob') {
      const allRemaining = await reqToPromise<CreatureRecord[]>(creaturesStore.getAll());
      const targetBlobKey = existing.textureRef.blobKey;
      const targetThumbKey = existing.textureRef.thumbBlobKey;

      const blobStillReferenced = allRemaining.some(
        (other) =>
          other.id !== id &&
          other.textureRef.kind === 'local-blob' &&
          other.textureRef.blobKey === targetBlobKey,
      );
      if (!blobStillReferenced) {
        blobsStore.delete(targetBlobKey);
        this.revokeCachedKey(targetBlobKey);
      }

      if (targetThumbKey) {
        const thumbStillReferenced = allRemaining.some(
          (other) =>
            other.id !== id &&
            other.textureRef.kind === 'local-blob' &&
            other.textureRef.thumbBlobKey === targetThumbKey,
        );
        if (!thumbStillReferenced) {
          blobsStore.delete(targetThumbKey);
          this.revokeCachedKey(targetThumbKey);
        }
      }
    }

    await txDone(tx);
    this.emit({ type: 'removed', id });
  }

  async resolveTextureUrl(record: CreatureRecord): Promise<string | null> {
    if (record.textureRef.kind === 'builtin') {
      return null;
    }
    if (record.textureRef.kind === 'remote-url') {
      return record.textureRef.textureUrl;
    }

    const { blobKey } = record.textureRef;
    const cached = this.objectUrlCache.get(blobKey);
    if (cached) {
      return cached.url;
    }

    const db = await this.openDb();
    const tx = db.transaction(BLOBS_STORE, 'readonly');
    const blobsStore = tx.objectStore(BLOBS_STORE);
    const raw = await reqToPromise<StoredBlobEntry | Blob | undefined>(blobsStore.get(blobKey));
    await txDone(tx);

    if (!raw) {
      return null;
    }

    const entry = raw instanceof Blob ? await blobToStoredEntry(raw) : raw;
    const created = storedEntryToUrl(entry);
    this.objectUrlCache.set(blobKey, created);
    return created.url;
  }

  subscribe(onEvent: (evt: RepoSyncEvent) => void): () => void {
    this.listeners.add(onEvent);
    return () => {
      this.listeners.delete(onEvent);
    };
  }

  async close(): Promise<void> {
    for (const key of Array.from(this.objectUrlCache.keys())) {
      this.revokeCachedKey(key);
    }
    if (this.dbPromise) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }
}
