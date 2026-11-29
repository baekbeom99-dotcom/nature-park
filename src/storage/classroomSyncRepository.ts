import type { MqttClient } from 'mqtt';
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

function isTestEnv(): boolean {
  try {
    return import.meta.env?.MODE === 'test';
  } catch {
    return false;
  }
}

const MQTT_BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';

function makeRoomTopic(roomId: string): string {
  const clean = roomId.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return `nature-park/bb99/room/${clean}`;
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
 * Offline-First Decorator around `LocalCreatureRepository` enabling real-time
 * cross-device classroom submission sync via:
 * 1. MQTT over WSS (`wss://broker.emqx.io:8084/mqtt`) — works across ANY network (Wi-Fi <-> LTE/5G) on GitHub Pages!
 * 2. `BroadcastChannel` — instant same-device multi-tab sync.
 * 3. LAN HTTP/SSE relay (`/api/classroom/*`) — when served by local Vite dev server.
 * All incoming submissions are idempotently deduplicated by `record.id`.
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

  // MQTT over WSS transport — pure TCP/TLS WebSocket works through every NAT & firewall!
  private mqttClient: MqttClient | null = null;
  private mqttTopic: string | null = null;
  private mqttConnected = false;
  private readonly pendingMqttOutbound: WireMessage[] = [];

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
    return Math.max(this.connectedPeers.size, this.ssePeerCount);
  }

  connect(roomId: string, role: ClassroomRole): void {
    const normalized = roomId.trim().toUpperCase();
    if (!normalized) return;

    if (this.channel || this.eventSource || this.mqttClient) {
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

    // 2. Connect via MQTT over WSS (works across ANY Wi-Fi / LTE / 5G devices on GitHub Pages!)
    if (typeof window !== 'undefined' && typeof WebSocket !== 'undefined' && !isTestEnv()) {
      void this.initMqttTransport(normalized, role);
    }
  }

  private async initMqttTransport(roomId: string, role: ClassroomRole): Promise<void> {
    try {
      const mqttModule = await import('mqtt');
      const mqtt = mqttModule.default ?? mqttModule;
      if (this.roomId !== roomId || this.role !== role) return;

      const topic = makeRoomTopic(roomId);
      const client = mqtt.connect(MQTT_BROKER_URL, {
        clientId: `np_${this.deviceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}_${Math.random().toString(36).slice(2, 6)}`,
        clean: true,
        reconnectPeriod: 2500,
        connectTimeout: 10000,
      });

      this.mqttClient = client;
      this.mqttTopic = topic;

      client.on('connect', () => {
        if (this.roomId !== roomId) {
          client.end(true);
          return;
        }
        this.mqttConnected = true;
        client.subscribe(topic, { qos: 1 }, () => {
          this.publishMqtt({
            type: 'PEER_HELLO',
            senderId: this.deviceId,
            role: this.role,
          });
          this.flushPendingMqtt();
        });
      });

      client.on('message', (_t, payloadBuf) => {
        try {
          const text =
            typeof payloadBuf === 'string' ? payloadBuf : new TextDecoder().decode(payloadBuf);
          const parsed = JSON.parse(text) as WireMessage;
          void this.handleWireMessage(parsed);
        } catch {
          // ignore malformed JSON frames
        }
      });

      client.on('close', () => {
        this.mqttConnected = false;
      });
    } catch {
      // MQTT unavailable — BroadcastChannel / LAN relay continue working
    }
  }

  private publishMqtt(msg: WireMessage): void {
    if (!this.mqttClient || !this.mqttTopic) return;
    if (!this.mqttConnected) {
      if (msg.type === 'CREATURE_SUBMITTED') {
        this.pendingMqttOutbound.push(msg);
      }
      return;
    }
    try {
      this.mqttClient.publish(this.mqttTopic, JSON.stringify(msg), { qos: 1 });
    } catch {
      if (msg.type === 'CREATURE_SUBMITTED') {
        this.pendingMqttOutbound.push(msg);
      }
    }
  }

  private flushPendingMqtt(): void {
    if (!this.mqttClient || !this.mqttTopic || !this.mqttConnected) return;
    while (this.pendingMqttOutbound.length > 0) {
      const msg = this.pendingMqttOutbound.shift();
      if (msg) this.publishMqtt(msg);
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
    if (this.mqttClient) {
      if (this.mqttConnected && this.mqttTopic) {
        try {
          this.mqttClient.publish(
            this.mqttTopic,
            JSON.stringify({ type: 'PEER_BYE', senderId: this.deviceId } satisfies WireMessage),
          );
        } catch {
          // ignore
        }
      }
      try {
        this.mqttClient.end(true);
      } catch {
        // ignore
      }
      this.mqttClient = null;
      this.mqttTopic = null;
      this.mqttConnected = false;
    }
    this.pendingMqttOutbound.length = 0;
    this.roomId = null;
    const hadPeers = this.connectedPeers.size > 0 || this.ssePeerCount > 0;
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
      const ack: WireMessage = {
        type: 'PEER_ACK',
        senderId: this.deviceId,
        role: this.role,
      };
      if (this.channel) {
        this.channel.postMessage(ack);
      }
      if (this.mqttConnected) {
        this.publishMqtt(ack);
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

    if (this.roomId && (this.channel || this.eventSource || this.mqttClient || typeof fetch === 'function')) {
      const textureDataUrl = blobs?.texture ? await blobToDataUrl(blobs.texture) : undefined;
      const thumbDataUrl = blobs?.thumb ? await blobToDataUrl(blobs.thumb) : undefined;
      if (this.channel) {
        const wire: WireMessage = {
          type: 'CREATURE_SUBMITTED',
          senderId: this.deviceId,
          record: saved,
          textureDataUrl,
          thumbDataUrl,
        };
        this.channel.postMessage(wire);
      }
      // Reliable QoS-1 WebSocket pub/sub across ANY network (Wi-Fi <-> LTE/5G on GitHub Pages!)
      if (this.mqttClient) {
        this.publishMqtt({
          type: 'CREATURE_SUBMITTED',
          senderId: this.deviceId,
          record: saved,
          textureDataUrl,
        });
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
    this.seenCreatureIds.add(record.id);
    const textureDataUrl = blobs?.texture ? await blobToDataUrl(blobs.texture) : undefined;
    const thumbDataUrl = blobs?.thumb ? await blobToDataUrl(blobs.thumb) : undefined;
    if (this.channel) {
      this.channel.postMessage({
        type: 'CREATURE_SUBMITTED',
        senderId: this.deviceId,
        record,
        textureDataUrl,
        thumbDataUrl,
      } satisfies WireMessage);
    }
    if (this.mqttClient) {
      this.publishMqtt({
        type: 'CREATURE_SUBMITTED',
        senderId: this.deviceId,
        record,
        textureDataUrl,
      });
    }
  }

  async close(): Promise<void> {
    this.disconnect();
    if (this.ownsLocalRepo) {
      await this.localRepo.close();
    }
  }
}
