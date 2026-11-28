import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ClassroomSyncRepository,
  type BroadcastChannelLike,
} from '../../src/storage/classroomSyncRepository';
import type { CreatureRecord } from '../../src/types/world';

/**
 * Deterministic in-memory BroadcastChannel hub so tests execute synchronously/reliably
 * while exercising the exact `nature-park-room-${roomId}` wire protocol.
 */
function createInMemoryChannelHub() {
  const rooms = new Map<string, Set<InMemChannel>>();

  class InMemChannel implements BroadcastChannelLike {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    private closed = false;
    private readonly name: string;

    constructor(name: string) {
      this.name = name;
      let set = rooms.get(name);
      if (!set) {
        set = new Set();
        rooms.set(name, set);
      }
      set.add(this);
    }

    postMessage(message: unknown): void {
      if (this.closed) return;
      const peers = rooms.get(this.name);
      if (!peers) return;
      const cloned = structuredClone(message);
      for (const peer of Array.from(peers)) {
        if (peer !== this && !peer.closed && peer.onmessage) {
          peer.onmessage({ data: cloned });
        }
      }
    }

    close(): void {
      this.closed = true;
      rooms.get(this.name)?.delete(this);
    }
  }

  return (channelName: string): BroadcastChannelLike => new InMemChannel(channelName);
}

function makeStudentCreature(overrides: Partial<CreatureRecord> = {}): CreatureRecord {
  return {
    id: overrides.id ?? `student-${crypto.randomUUID()}`,
    schemaVersion: 1,
    speciesId: overrides.speciesId ?? 'rabbit',
    biomeId: overrides.biomeId ?? 'grassland',
    nickname: overrides.nickname ?? '깡총이',
    studentName: overrides.studentName ?? '서연',
    source: overrides.source ?? 'digital',
    visibility: 'active',
    textureRef: overrides.textureRef ?? { kind: 'builtin' },
    scale: 1,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('ClassroomSyncRepository', () => {
  const repos: ClassroomSyncRepository[] = [];

  afterEach(async () => {
    for (const r of repos.splice(0)) {
      await r.close();
    }
  });

  it('tracks peer presence across host and student nodes and updates on disconnect', async () => {
    const channelFactory = createInMemoryChannelHub();

    const host = new ClassroomSyncRepository({
      dbName: `host-db-${crypto.randomUUID()}`,
      channelFactory,
    });
    const studentA = new ClassroomSyncRepository({
      dbName: `stuA-db-${crypto.randomUUID()}`,
      channelFactory,
    });
    const studentB = new ClassroomSyncRepository({
      dbName: `stuB-db-${crypto.randomUUID()}`,
      channelFactory,
    });
    repos.push(host, studentA, studentB);

    const hostPresenceLog: number[] = [];
    host.onPresenceChange((n) => hostPresenceLog.push(n));

    host.connect('ab12', 'host');
    expect(host.getRoomId()).toBe('AB12');
    expect(host.getRole()).toBe('host');

    studentA.connect('AB12', 'student');
    expect(host.getConnectedPeers()).toBe(1);
    expect(studentA.getConnectedPeers()).toBe(1);

    studentB.connect('ab12', 'student');
    expect(host.getConnectedPeers()).toBe(2);

    studentA.disconnect();
    expect(host.getConnectedPeers()).toBe(1);
    expect(hostPresenceLog).toEqual([1, 2, 1]);
  });

  it('syncs student creature submissions + texture blobs to host idempotently and isolates rooms', async () => {
    const channelFactory = createInMemoryChannelHub();

    const host = new ClassroomSyncRepository({
      dbName: `sync-host-${crypto.randomUUID()}`,
      roomId: '7788',
      role: 'host',
      channelFactory,
    });
    const student = new ClassroomSyncRepository({
      dbName: `sync-stu-${crypto.randomUUID()}`,
      roomId: '7788',
      role: 'student',
      channelFactory,
    });
    const otherRoomHost = new ClassroomSyncRepository({
      dbName: `other-host-${crypto.randomUUID()}`,
      roomId: '9999',
      role: 'host',
      channelFactory,
    });
    repos.push(host, student, otherRoomHost);

    const receivedOnHost: Array<{ record: CreatureRecord; dataUrl?: string }> = [];
    const receivedOnOther: CreatureRecord[] = [];

    host.onRemoteCreature((record, dataUrl) => {
      receivedOnHost.push({ record, dataUrl });
    });
    otherRoomHost.onRemoteCreature((record) => {
      receivedOnOther.push(record);
    });

    const texBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: 'image/png',
    });
    const record = makeStudentCreature({ id: 'shared-rabbit-1', studentName: '지우' });

    const savedOnStudent = await student.save(record, { texture: texBlob });
    expect(savedOnStudent.roomId).toBe('7788');

    // Allow async IndexedDB write inside host wire handler to complete
    await new Promise((r) => setTimeout(r, 30));

    expect(receivedOnHost).toHaveLength(1);
    expect(receivedOnHost[0].record.id).toBe('shared-rabbit-1');
    expect(receivedOnHost[0].record.studentName).toBe('지우');
    expect(receivedOnHost[0].dataUrl?.startsWith('data:image/png;base64,')).toBe(true);

    // Re-broadcasting the exact same creature ID must be ignored (idempotency)
    await student.broadcastRecord(savedOnStudent, { texture: texBlob });
    await new Promise((r) => setTimeout(r, 25));

    expect(receivedOnHost).toHaveLength(1);
    const hostList = await host.list({ biomeId: 'grassland' });
    expect(hostList).toHaveLength(1);

    const hostResolvedTex = await host.resolveTextureUrl(hostList[0]);
    expect(hostResolvedTex).not.toBeNull();

    // Isolated room 9999 received nothing
    expect(receivedOnOther).toHaveLength(0);
  });
});
