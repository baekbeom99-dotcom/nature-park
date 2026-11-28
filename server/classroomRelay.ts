import os from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

interface RoomSubmission {
  id: string;
  senderId: string;
  record: Record<string, unknown>;
  textureDataUrl?: string;
  thumbDataUrl?: string;
  receivedAt: number;
}

interface RoomState {
  clients: Set<ServerResponse>;
  recent: RoomSubmission[];
}

const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8MB for high-res colored/scanned PNG
const MAX_RECENT_PER_ROOM = 30;

function getLanIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function classroomRelayPlugin(): Plugin {
  const rooms = new Map<string, RoomState>();

  const getOrCreateRoom = (roomId: string): RoomState => {
    let room = rooms.get(roomId);
    if (!room) {
      room = { clients: new Set(), recent: [] };
      rooms.set(roomId, room);
    }
    return room;
  };

  const broadcastSse = (room: RoomState, eventName: string, data: unknown): void => {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of room.clients) {
      try {
        client.write(frame);
      } catch {
        room.clients.delete(client);
      }
    }
  };

  return {
    name: 'nature-park-classroom-relay',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? '';
        if (!rawUrl.startsWith('/api/classroom/')) {
          next();
          return;
        }

        const parsed = new URL(rawUrl, 'http://localhost');
        const pathname = parsed.pathname;

        // 1. Host LAN info for QR code generation
        if (req.method === 'GET' && pathname === '/api/classroom/info') {
          const ips = getLanIpv4Addresses();
          const addr = server.httpServer?.address();
          const port =
            typeof addr === 'object' && addr && 'port' in addr ? addr.port : 5188;
          sendJson(res, 200, {
            lanIps: ips,
            primaryIp: ips[0] ?? '127.0.0.1',
            port,
          });
          return;
        }

        // 2. SSE real-time stream for a room
        if (req.method === 'GET' && pathname === '/api/classroom/stream') {
          const roomId = (parsed.searchParams.get('room') ?? '').trim();
          if (!roomId) {
            sendJson(res, 400, { error: 'room parameter required' });
            return;
          }
          const room = getOrCreateRoom(roomId);

          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.flushHeaders?.();

          room.clients.add(res);
          broadcastSse(room, 'peers', { count: Math.max(0, room.clients.size - 1) });

          const heartbeat = setInterval(() => {
            try {
              res.write(': ping\n\n');
            } catch {
              clearInterval(heartbeat);
            }
          }, 20000);

          req.on('close', () => {
            clearInterval(heartbeat);
            room.clients.delete(res);
            broadcastSse(room, 'peers', { count: Math.max(0, room.clients.size - 1) });
          });
          return;
        }

        // 3. Student artwork submission endpoint
        if (req.method === 'POST' && pathname === '/api/classroom/submit') {
          void readJsonBody(req)
            .then((body) => {
              const data = body as {
                roomId?: string;
                senderId?: string;
                record?: Record<string, unknown>;
                textureDataUrl?: string;
                thumbDataUrl?: string;
              };
              const roomId = (data.roomId ?? '').trim();
              if (!roomId || !data.record || typeof data.record.id !== 'string') {
                sendJson(res, 400, { error: 'roomId and record.id required' });
                return;
              }

              const room = getOrCreateRoom(roomId);
              const submission: RoomSubmission = {
                id: data.record.id,
                senderId: data.senderId ?? 'student',
                record: data.record,
                textureDataUrl: data.textureDataUrl,
                thumbDataUrl: data.thumbDataUrl,
                receivedAt: Date.now(),
              };

              if (!room.recent.some((r) => r.id === submission.id)) {
                room.recent.push(submission);
                if (room.recent.length > MAX_RECENT_PER_ROOM) {
                  room.recent.shift();
                }
              }

              broadcastSse(room, 'creature', submission);
              sendJson(res, 200, {
                ok: true,
                deliveredClients: room.clients.size,
              });
            })
            .catch((err: unknown) => {
              const msg = err instanceof Error ? err.message : 'Invalid JSON';
              sendJson(res, 400, { error: msg });
            });
          return;
        }

        next();
      });
    },
  };
}
