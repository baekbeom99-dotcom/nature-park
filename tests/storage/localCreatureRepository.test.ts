import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalCreatureRepository } from '../../src/storage/localCreatureRepository';
import type { CreatureRecord, RepoSyncEvent } from '../../src/types/world';

function makeRecord(overrides: Partial<CreatureRecord> = {}): CreatureRecord {
  return {
    id: overrides.id ?? 'creature-1',
    schemaVersion: 1,
    speciesId: overrides.speciesId ?? 'blue-tang',
    biomeId: overrides.biomeId ?? 'ocean',
    nickname: overrides.nickname ?? '파랑이',
    studentName: overrides.studentName ?? '민준',
    source: overrides.source ?? 'digital',
    visibility: overrides.visibility ?? 'active',
    textureRef: overrides.textureRef ?? { kind: 'builtin' },
    scale: overrides.scale ?? 1,
    createdAt: overrides.createdAt ?? 1000,
    ...overrides,
  };
}

describe('LocalCreatureRepository', () => {
  const openRepos: LocalCreatureRepository[] = [];

  function createRepo(dbName?: string): LocalCreatureRepository {
    const repo = new LocalCreatureRepository(dbName ? { dbName } : undefined);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    for (const repo of openRepos.splice(0)) {
      await repo.close();
    }
    vi.restoreAllMocks();
  });

  it('uses nature-park-db with separated creatures and blobs stores by default', async () => {
    const repo = createRepo();
    await repo.save(makeRecord({ id: 'default-db-check' }));
    await repo.close();

    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('nature-park-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    expect(db.objectStoreNames.contains('creatures')).toBe(true);
    expect(db.objectStoreNames.contains('blobs')).toBe(true);
    db.close();
  });

  it('saves, filters, updates visibility, and emits subscription events', async () => {
    const repo = createRepo(`test-db-${ crypto.randomUUID() }`);
    const events: RepoSyncEvent[] = [];
    const unsubscribe = repo.subscribe((evt) => events.push(evt));

    await repo.save(
      makeRecord({ id: 'c1', source: 'preset', visibility: 'active', createdAt: 20 }),
    );
    await repo.save(
      makeRecord({ id: 'c2', source: 'digital', visibility: 'active', createdAt: 10 }),
    );
    await repo.save(
      makeRecord({ id: 'c3', biomeId: 'grassland', source: 'scan', visibility: 'archived', createdAt: 30 }),
    );

    const allOrdered = await repo.list();
    expect(allOrdered.map((r) => r.id)).toEqual(['c2', 'c1', 'c3']);

    const activeOcean = await repo.list({ biomeId: 'ocean', visibility: 'active' });
    expect(activeOcean.map((r) => r.id)).toEqual(['c2', 'c1']);

    const digitalOnly = await repo.list({ source: 'digital' });
    expect(digitalOnly.map((r) => r.id)).toEqual(['c2']);

    await repo.updateVisibility(['c2'], 'archived');
    expect((await repo.list({ visibility: 'archived' })).map((r) => r.id)).toEqual(['c2', 'c3']);

    await repo.updateVisibility(['c2'], 'active');
    expect((await repo.list({ visibility: 'active' })).map((r) => r.id)).toEqual(['c2', 'c1']);

    await repo.remove('c1');
    expect((await repo.list()).map((r) => r.id)).toEqual(['c2', 'c3']);

    expect(events).toEqual([
      { type: 'saved', id: 'c1' },
      { type: 'saved', id: 'c2' },
      { type: 'saved', id: 'c3' },
      { type: 'updated', id: 'c2' },
      { type: 'updated', id: 'c2' },
      { type: 'removed', id: 'c1' },
    ]);

    unsubscribe();
    await repo.remove('c3');
    expect(events).toHaveLength(6);
  });

  it('stores texture blobs separately, resolves cached ObjectURLs, and cleans up blobs on remove', async () => {
    const dbName = `blob-db-${crypto.randomUUID()}`;
    const repo = createRepo(dbName);

    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;

    let seq = 0;
    const revoked: string[] = [];
    const createMock = vi.fn(() => {
      seq += 1;
      return `blob:nature-park/${seq}`;
    });
    const revokeMock = vi.fn((url: string) => {
      revoked.push(url);
    });

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeMock,
    });

    try {
      const texBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
      const thumbBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });

      const saved = await repo.save(makeRecord({ id: 'student-fish-1' }), {
        texture: texBlob,
        thumb: thumbBlob,
      });

      expect(saved.textureRef).toEqual({
        kind: 'local-blob',
        blobKey: 'tex:student-fish-1',
        thumbBlobKey: 'thumb:student-fish-1',
      });

      const url1 = await repo.resolveTextureUrl(saved);
      const url2 = await repo.resolveTextureUrl(saved);
      expect(url1).toBe('blob:nature-park/1');
      expect(url2).toBe('blob:nature-park/1');
      expect(createMock).toHaveBeenCalledTimes(1);

      expect(
        await repo.resolveTextureUrl(makeRecord({ textureRef: { kind: 'builtin' } })),
      ).toBeNull();
      expect(
        await repo.resolveTextureUrl(
          makeRecord({
            textureRef: { kind: 'remote-url', textureUrl: 'https://cdn.example/fish.png' },
          }),
        ),
      ).toBe('https://cdn.example/fish.png');

      await repo.remove('student-fish-1');
      expect(revoked).toContain('blob:nature-park/1');
      expect(await repo.resolveTextureUrl(saved)).toBeNull();
    } finally {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: origCreate,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: origRevoke,
      });
    }
  });

  it('falls back to data URLs cleanly when URL.createObjectURL is unavailable', async () => {
    const dbName = `fallback-db-${crypto.randomUUID()}`;
    const repo = createRepo(dbName);
    const texBlob = new Blob([new Uint8Array([65, 66, 67])], { type: 'image/png' });
    const saved = await repo.save(makeRecord({ id: 'fallback-fish' }), { texture: texBlob });
    const resolved = await repo.resolveTextureUrl(saved);
    expect(resolved).toBe('data:image/png;base64,QUJD');
  });
});
