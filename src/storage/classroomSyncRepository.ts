import type { DataConnection, Peer } from 'peerjs';
import type {
  BiomeId,
  CreatureRecord,
  CreatureRepository,
  CreatureSource,
  RepoSyncEvent,
} from '../types/world';
import { LocalCreatureRepository } from './localCreatureRepository';

function isStaticGitHubPages(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('.github.io');
}

function makeHostPeerId(roomId: string): string {
  return `np-room-bb99-${roomId.replace(/[^A-Z0-9]/gi, '').toUpperCase()}`;
}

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
  private eventSource: EventSource | null = null;
  private ssePeerCount = 0;

  // WebRTC P2P (PeerJS) transport — works across ANY two devices on static GitHub Pages!
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private readonly peerConns = new Map<string, DataConnection>();
  private readonly pendingOutbound: WireMessage[] = [];
  private peerRetryTimer: ReturnType<typeof setTimeout> | null = null;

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
    const rtcCount =
      this.role === 'host'
        ? this.peerConns.size
        : this.hostConn?.open
          ? 1
          : 0;
    return Math.max(this.connectedPeers.size, this.ssePeerCount, rtcCount);
  }

  connect(roomId: string, role: ClassroomRole): void {
    const normalized = roomId.trim().toUpperCase();
    if (!normalized) return;

    if (this.channel || this.eventSource || this.peer) {
      this.disconnect();
    }

    this.roomId = normalized;
    this.role = role;

    const ch = this.channelFactory(`nature-park-room-${normalized}`);
    if (ch) {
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

    // 1. Connect to LAN HTTP/SSE classroom relay when hosted on a local server (skip on static GitHub Pages)
    if (
      typeof EventSource !== 'undefined' &&
      typeof window !== 'undefined' &&
      window.location.protocol.startsWith('http') &&
      !isStaticGitHubPages()
    ) {
      try {
        const es = new EventSource(`/api/classroom/stream?room=${encodeURIComponent(normalized)}`);
        es.addEventListener('peers', (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(String(ev.data)) as { count?: number };
            if (typeof payload.count === 'number') {
              this.ssePeerCount = payload.count;
              this.emitPresence();
            }
          } catch {
            // ignore malformed SSE frame
          }
        });
        es.addEventListener('creature', (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(String(ev.data)) as {
              senderId: string;
              record: CreatureRecord;
              textureDataUrl?: string;
              thumbDataUrl?: string;
            };
            void this.handleWireMessage({
              type: 'CREATURE_SUBMITTED',
              senderId: payload.senderId,
              record: payload.record,
              textureDataUrl: payload.textureDataUrl,
              thumbDataUrl: payload.thumbDataUrl,
            });
          } catch {
            // ignore malformed SSE frame
          }
        });
        this.eventSource = es;
      } catch {
        // Offline / no relay server available
      }
    }

    // 2. Connect via WebRTC P2P (PeerJS) so cross-device sync works on GitHub Pages AND any network!
    if (typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined') {
      void this.initPeerTransport(normalized, role);
    }
  }

  private async initPeerTransport(roomId: string, role: ClassroomRole): Promise<void> {
    try {
      const { Peer: PeerCtor } = await import('peerjs');
      // Abort if disconnected or room changed while dynamic import loaded
      if (this.roomId !== roomId || this.role !== role) return;

      const hostPeerId = makeHostPeerId(roomId);
      const peer = role === 'host' ? new PeerCtor(hostPeerId, { debug: 0 }) : new PeerCtor({ debug: 0 });
      this.peer = peer;

      peer.on('disconnected', () => {
        if (this.roomId === roomId && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            // ignore reconnect error
          }
        }
      });

      const clearRetry = () => {
        if (this.peerRetryTimer) {
          clearTimeout(this.peerRetryTimer);
          this.peerRetryTimer = null;
        }
      };

      const attachConnection = (conn: DataConnection) => {
        conn.on('open', () => {
          if (this.roomId !== roomId) {
            conn.close();
            return;
          }
          if (role === 'host') {
            this.peerConns.set(conn.peer, conn);
          } else {
            this.hostConn = conn;
            this.flushPendingOutbound();
          }
          this.emitPresence();
        });

        conn.on('data', (data: unknown) => {
          void this.handleWireMessage(data as WireMessage);
        });

        const handleClose = () => {
          if (role === 'host') {
            this.peerConns.delete(conn.peer);
          } else if (this.hostConn === conn) {
            this.hostConn = null;
            // Auto-reconnect student to host if still in the same room
            if (this.roomId === roomId && this.peer && !this.peer.destroyed) {
              clearRetry();
              this.peerRetryTimer = setTimeout(() => {
                if (this.roomId === roomId && this.peer && !this.peer.destroyed && !this.hostConn) {
                  attachConnection(this.peer.connect(hostPeerId, { reliable: true }));
                }
              }, 2200);
            }
          }
          this.emitPresence();
        };

        conn.on('close', handleClose);
        conn.on('error', handleClose);
      };

      if (role === 'host') {
        peer.on('connection', (conn) => attachConnection(conn));
        peer.on('error', (err) => {
          const errType = (err as { type?: string })?.type;
          if (errType === 'unavailable-id' && this.roomId === roomId) {
            // Previous tab's socket may still be closing on signaling server; retry once cleanly
            clearRetry();
            this.peerRetryTimer = setTimeout(() => {
              if (this.roomId === roomId && this.role === 'host') {
                this.destroyPeerOnly();
                void this.initPeerTransport(roomId, 'host');
              }
            }, 2500);
          }
        });
      } else {
        const dialHost = () => {
          if (this.roomId !== roomId || !this.peer || this.peer.destroyed || this.hostConn?.open) return;
          attachConnection(this.peer.connect(hostPeerId, { reliable: true }));
        };
        peer.on('open', dialHost);
        peer.on('error', () => {
          // Host room might not be open yet — quietly retry every 2.5s
          if (this.roomId === roomId && !this.hostConn?.open) {
            clearRetry();
            this.peerRetryTimer = setTimeout(dialHost, 2500);
          }
        });
      }
    } catch {
      // PeerJS unavailable — BroadcastChannel / LAN relay continue working
    }
  }

  private flushPendingOutbound(): void {
    if (!this.hostConn?.open || this.pendingOutbound.length === 0) return;
    while (this.pendingOutbound.length > 0) {
      const msg = this.pendingOutbound.shift();
      if (msg) {
        try {
          this.hostConn.send(msg);
        } catch {
          // ignore send errors
        }
      }
    }
  }

  private destroyPeerOnly(): void {
    if (this.peerRetryTimer) {
      clearTimeout(this.peerRetryTimer);
      this.peerRetryTimer = null;
    }
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    for (const conn of this.peerConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.peerConns.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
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
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    const hadRtc = this.peerConns.size > 0 || Boolean(this.hostConn?.open);
    this.destroyPeerOnly();
    this.pendingOutbound.length = 0;
    this.roomId = null;
    const hadPeers = this.connectedPeers.size > 0 || this.ssePeerCount > 0 || hadRtc;
    this.connectedPeers.clear();
    this.ssePeerCount = 0;
    if (hadPeers) {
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
    const count = this.getConnectedPeers();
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

    if (this.roomId && (this.channel || this.eventSource || this.peer || typeof fetch === 'function')) {
      const textureDataUrl = blobs?.texture ? await blobToDataUrl(blobs.texture) : undefined;
      const thumbDataUrl = blobs?.thumb ? await blobToDataUrl(blobs.thumb) : undefined;
      const wire: WireMessage = {
        type: 'CREATURE_SUBMITTED',
        senderId: this.deviceId,
        record: saved,
        textureDataUrl,
        thumbDataUrl,
      };
      if (this.channel) {
        this.channel.postMessage(wire);
      }
      // Send over WebRTC P2P DataChannel (works across ANY devices on GitHub Pages!)
      const rtcWire: WireMessage = {
        type: 'CREATURE_SUBMITTED',
        senderId: this.deviceId,
        record: saved,
        textureDataUrl,
      };
      if (this.role === 'student') {
        if (this.hostConn?.open) {
          try {
            this.hostConn.send(rtcWire);
          } catch {
            this.pendingOutbound.push(rtcWire);
          }
        } else if (this.peer) {
          this.pendingOutbound.push(rtcWire);
        }
      } else if (this.peerConns.size > 0) {
        for (const conn of this.peerConns.values()) {
          if (conn.open) {
            try {
              conn.send(rtcWire);
            } catch {
              // ignore individual peer errors
            }
          }
        }
      }
      if (
        typeof fetch === 'function' &&
        typeof window !== 'undefined' &&
        window.location.protocol.startsWith('http') &&
        !isStaticGitHubPages()
      ) {
        try {
          await fetch('/api/classroom/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              roomId: this.roomId,
              senderId: this.deviceId,
              record: saved,
              textureDataUrl,
              thumbDataUrl,
            }),
          });
        } catch {
          // Offline / relay unavailable — local IndexedDB save already succeeded
        }
      }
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
