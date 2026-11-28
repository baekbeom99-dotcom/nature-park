import type {
  BiomeId,
  CreatureRecord,
  CreatureRepository,
  CreatureSource,
  RepoSyncEvent,
} from '../types/world';
import { LocalCreatureRepository } from './localCreatureRepository';

export type ClassroomRole = 'host' | 'student';

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface ClassroomSyncRepositoryOptions {
  localRepo?: LocalCreatureRepository;
  dbName?: string;
  roomId?: string;
  role?: ClassroomRole;
  deviceId?: string;
  channelFactory?: (channelName: string) => BroadcastChannelLike | null;
}

type WireMessage =
  | { type: 'PEER_HELLO'; senderId: string; role: ClassroomRole }
  | { type: 'PEER_ACK'; senderId: string; role: ClassroomRole }
  | { type: 'PEER_BYE'; senderId: string }
  | {
      type: 'CREATURE_SUBMITTED';
      senderId: string;
      record: CreatureRecord;
      textureDataUrl?: string;
      thumbDataUrl?: string;
    };

async function blobToDataUrl(blob: Blob): Promise<string> {
  const mime = blob.type || 'image/png';
  let buffer: ArrayBuffer;
  if (typeof blob.arrayBuffer === 'function') {
    buffer = await blob.arrayBuffer();
  } else {
    buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
      reader.readAsArrayBuffer(blob);
    });
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = typeof btoa === 'function' ? btoa(binary) : '';
  return `data:${mime};base64,${base64}`;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || commaIdx < 0) return null;
  const header = dataUrl.slice(5, commaIdx);
  const mime = header.split(';')[0] || 'image/png';
  const base64 = dataUrl.slice(commaIdx + 1);
  if (typeof atob !== 'function') return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function defaultChannelFactory(channelName: string): BroadcastChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const ch = new BroadcastChannel(channelName);
  (ch as unknown as { unref?: () => void }).unref?.();
  return ch as unknown as BroadcastChannelLike;
}

function makeDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Offline-First Decorator around `LocalCreatureRepository` enabling multi-tab / classroom
 * real-time submission sync over `BroadcastChannel('nature-park-room-${roomId}')` with
 * idempotent deduplication by `record.id`.
 */
export class ClassroomSyncRepository implements CreatureRepository {
  private readonly localRepo: LocalCreatureRepository;
  private readonly ownsLocalRepo: boolean;
  private readonly deviceId: string;
  private readonly channelFactory: (channelName: string) => BroadcastChannelLike | null;

  private roomId: string | null = null;
  private role: ClassroomRole = 'student';
  private channel: BroadcastChannelLike | null = null;

  private readonly connectedPeers = new Set<string>();
  private readonly seenCreatureIds = new Set<string>();
  private readonly remoteListeners = new Set<
    (record: CreatureRecord, textureDataUrl?: string) => void
  >();
  private readonly presenceListeners = new Set<(peerCount: number) => void>();

  constructor(options?: ClassroomSyncRepositoryOptions) {
    if (options?.localRepo) {
      this.localRepo = options.localRepo;
      this.ownsLocalRepo = false;
    } else {
      this.localRepo = new LocalCreatureRepository(
        options?.dbName ? { dbName: options.dbName } : undefined,
      );
      this.ownsLocalRepo = true;
    }

    this.deviceId = options?.deviceId ?? makeDeviceId();
    this.channelFactory = options?.channelFactory ?? defaultChannelFactory;

    if (options?.role) {
      this.role = options.role;
    }
    if (options?.roomId) {
      this.connect(options.roomId, options.role ?? 'student');
    }
  }

  getRoomId(): string | null {
    return this.roomId;
  }

  getRole(): ClassroomRole {
    return this.role;
  }

  getDeviceId(): string {
    return this.deviceId;
  }

  getConnectedPeers(): number {
    return this.connectedPeers.size;
  }

  connect(roomId: string, role: ClassroomRole): void {
    const normalized = roomId.trim().toUpperCase();
    if (!normalized) return;

    if (this.channel) {
      this.disconnect();
    }

    this.roomId = normalized;
    this.role = role;

    const ch = this.channelFactory(`nature-park-room-${normalized}`);
    if (!ch) return;

    this.channel = ch;
    ch.onmessage = (event: { data: unknown }) => {
      void this.handleWireMessage(event.data as WireMessage);
    };

    const hello: WireMessage = {
      type: 'PEER_HELLO',
      senderId: this.deviceId,
      role: this.role,
    };
    ch.postMessage(hello);
  }

  disconnect(): void {
    if (this.channel) {
      try {
        const bye: WireMessage = { type: 'PEER_BYE', senderId: this.deviceId };
        this.channel.postMessage(bye);
      } catch {
        // Ignore closed channel errors
      }
      this.channel.onmessage = null;
      this.channel.close();
      this.channel = null;
    }
    this.roomId = null;
    if (this.connectedPeers.size > 0) {
      this.connectedPeers.clear();
      this.emitPresence();
    }
  }

  onRemoteCreature(
    cb: (record: CreatureRecord, textureDataUrl?: string) => void,
  ): () => void {
    this.remoteListeners.add(cb);
    return () => {
      this.remoteListeners.delete(cb);
    };
  }

  onPresenceChange(cb: (peerCount: number) => void): () => void {
    this.presenceListeners.add(cb);
    return () => {
      this.presenceListeners.delete(cb);
    };
  }

  private emitPresence(): void {
    const count = this.connectedPeers.size;
    for (const cb of this.presenceListeners) {
      cb(count);
    }
  }

  private async handleWireMessage(msg: WireMessage | null | undefined): Promise<void> {
    if (!msg || typeof msg !== 'object' || !('type' in msg) || !('senderId' in msg)) {
      return;
    }
    if (msg.senderId === this.deviceId) {
      return;
    }

    if (msg.type === 'PEER_HELLO') {
      const added = !this.connectedPeers.has(msg.senderId);
      this.connectedPeers.add(msg.senderId);
      if (added) this.emitPresence();
      if (this.channel) {
        const ack: WireMessage = {
          type: 'PEER_ACK',
          senderId: this.deviceId,
          role: this.role,
        };
        this.channel.postMessage(ack);
      }
      return;
    }

    if (msg.type === 'PEER_ACK') {
      if (!this.connectedPeers.has(msg.senderId)) {
        this.connectedPeers.add(msg.senderId);
        this.emitPresence();
      }
      return;
    }

    if (msg.type === 'PEER_BYE') {
      if (this.connectedPeers.delete(msg.senderId)) {
        this.emitPresence();
      }
      return;
    }

    if (msg.type === 'CREATURE_SUBMITTED') {
      const incoming = msg.record;
      if (!incoming?.id || this.seenCreatureIds.has(incoming.id)) {
        return;
      }
      this.seenCreatureIds.add(incoming.id);

      let blobs: { texture: Blob; thumb?: Blob } | undefined;
      if (msg.textureDataUrl) {
        const texBlob = dataUrlToBlob(msg.textureDataUrl);
        const thumbBlob = msg.thumbDataUrl ? (dataUrlToBlob(msg.thumbDataUrl) ?? undefined) : undefined;
        if (texBlob) {
          blobs = thumbBlob ? { texture: texBlob, thumb: thumbBlob } : { texture: texBlob };
        }
      }

      const saved = await this.localRepo.save(incoming, blobs);
      for (const listener of this.remoteListeners) {
        listener(saved, msg.textureDataUrl);
      }
    }
  }

  async list(filter?: {
    biomeId?: BiomeId;
    visibility?: 'active' | 'archived';
    source?: CreatureSource;
  }): Promise<CreatureRecord[]> {
    return this.localRepo.list(filter);
  }

  async save(
    record: CreatureRecord,
    blobs?: { texture: Blob; thumb?: Blob },
  ): Promise<CreatureRecord> {
    const stamped: CreatureRecord = {
      ...record,
      roomId: record.roomId ?? this.roomId ?? undefined,
      authorDeviceId: record.authorDeviceId ?? this.deviceId,
    };

    this.seenCreatureIds.add(stamped.id);
    const saved = await this.localRepo.save(stamped, blobs);

    if (this.channel) {
      const textureDataUrl = blobs?.texture ? await blobToDataUrl(blobs.texture) : undefined;
      const thumbDataUrl = blobs?.thumb ? await blobToDataUrl(blobs.thumb) : undefined;
      const wire: WireMessage = {
        type: 'CREATURE_SUBMITTED',
        senderId: this.deviceId,
        record: saved,
        textureDataUrl,
        thumbDataUrl,
      };
      this.channel.postMessage(wire);
    }

    return saved;
  }

  async updateVisibility(ids: string[], visibility: 'active' | 'archived'): Promise<void> {
    return this.localRepo.updateVisibility(ids, visibility);
  }

  async remove(id: string): Promise<void> {
    return this.localRepo.remove(id);
  }

  async resolveTextureUrl(record: CreatureRecord): Promise<string | null> {
    return this.localRepo.resolveTextureUrl(record);
  }

  subscribe(onEvent: (evt: RepoSyncEvent) => void): () => void {
    return this.localRepo.subscribe(onEvent);
  }

  /**
   * Re-broadcasts an already-saved record over the active room channel (idempotent on peers).
   */
  async broadcastRecord(
    record: CreatureRecord,
    blobs?: { texture: Blob; thumb?: Blob },
  ): Promise<void> {
    if (!this.channel) return;
    this.seenCreatureIds.add(record.id);
    const textureDataUrl = blobs?.texture ? await blobToDataUrl(blobs.texture) : undefined;
    const thumbDataUrl = blobs?.thumb ? await blobToDataUrl(blobs.thumb) : undefined;
    this.channel.postMessage({
      type: 'CREATURE_SUBMITTED',
      senderId: this.deviceId,
      record,
      textureDataUrl,
      thumbDataUrl,
    } satisfies WireMessage);
  }

  async close(): Promise<void> {
    this.disconnect();
    if (this.ownsLocalRepo) {
      await this.localRepo.close();
    }
  }
}
