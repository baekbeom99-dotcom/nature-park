import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { BiomeId } from '../types/world';
import './phase4.css';

export const BIOME_OPTIONS: { id: BiomeId; label: string; emoji: string; disabled?: boolean }[] = [
  { id: 'ocean', label: '바다', emoji: '🌊', disabled: false },
  { id: 'grassland', label: '초원', emoji: '🌿', disabled: true },
  { id: 'desert', label: '사막', emoji: '🏜️', disabled: true },
];

export interface BiomeSwitcherProps {
  currentBiome: BiomeId;
  onSelectBiome: (id: BiomeId) => void;
}

export function BiomeSwitcher({ currentBiome, onSelectBiome }: BiomeSwitcherProps) {
  return (
    <div className="np-p4-pill-bar" role="group" aria-label="바이옴 선택" data-testid="biome-switcher">
      {BIOME_OPTIONS.map((b) => (
        <button
          key={b.id}
          type="button"
          disabled={Boolean(b.disabled)}
          title={b.disabled ? '준비 중' : undefined}
          aria-pressed={currentBiome === b.id}
          className={currentBiome === b.id ? 'active' : ''}
          onClick={() => {
            if (!b.disabled) onSelectBiome(b.id);
          }}
        >
          {b.emoji} {b.label}
        </button>
      ))}
    </div>
  );
}

export interface EcosystemBarProps {
  enabled: boolean;
  trophicCounts?: { producer: number; herbivore: number; carnivore: number };
  onToggle: (next: boolean) => void;
}

export function EcosystemBar({ enabled, trophicCounts, onToggle }: EcosystemBarProps) {
  const counts = trophicCounts ?? { producer: 0, herbivore: 0, carnivore: 0 };
  return (
    <div className="np-p4-ecobar" data-testid="ecosystem-bar" aria-label="먹이사슬 상태 바">
      <button
        type="button"
        className="np-p4-ecobar-btn"
        aria-pressed={enabled}
        onClick={() => onToggle(!enabled)}
      >
        🔄 먹이사슬 {enabled ? 'ON' : 'OFF'}
      </button>

      {enabled && (
        <div className="np-p4-ecobadges" data-testid="ecosystem-badges">
          <span aria-label="생산자 수">🌱 {counts.producer}</span>
          <span>·</span>
          <span aria-label="초식·잡식 수">🐰 {counts.herbivore}</span>
          <span>·</span>
          <span aria-label="육식 수">🦊 {counts.carnivore}</span>
          <span>·</span>
          <span className="np-p4-shield">🛡️ 학생작품 보호</span>
        </div>
      )}
    </div>
  );
}

export interface ClassroomSyncModalProps {
  open: boolean;
  roomId: string | null;
  role: 'host' | 'student';
  connectedPeers: number;
  onClose: () => void;
  onConnect: (roomId: string, role: 'host' | 'student') => void;
  onDisconnect: () => void;
}

export function generateRoomCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function ClassroomSyncModal({
  open,
  roomId,
  role,
  connectedPeers,
  onClose,
  onConnect,
  onDisconnect,
}: ClassroomSyncModalProps) {
  const [selectedRole, setSelectedRole] = useState<'host' | 'student'>(role);
  const [codeInput, setCodeInput] = useState<string>(roomId ?? '1234');
  const [lanIps, setLanIps] = useState<string[]>([]);
  const [selectedOrigin, setSelectedOrigin] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSelectedRole(role);
  }, [role]);

  useEffect(() => {
    if (roomId) setCodeInput(roomId);
  }, [roomId]);

  // Fetch LAN IP from relay server so QR points to a phone-reachable address
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const basePath = window.location.pathname.replace(/\/$/, '');
    const fallbackOrigin = `${window.location.origin}${basePath}`;
    setSelectedOrigin((prev) => prev || fallbackOrigin);

    const isLocal =
      window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    if (!isLocal || typeof fetch !== 'function') return;

    let active = true;
    fetch('/api/classroom/info')
      .then((res) => (res.ok ? res.json() : null))
      .then((info: { lanIps?: string[]; primaryIp?: string; port?: number } | null) => {
        if (!active || !info) return;
        const ips = info.lanIps ?? [];
        setLanIps(ips);
        if (info.primaryIp && info.primaryIp !== '127.0.0.1') {
          setSelectedOrigin(`http://${info.primaryIp}:${info.port ?? window.location.port}`);
        }
      })
      .catch(() => {
        // Keep current origin if relay info endpoint is not present
      });
    return () => {
      active = false;
    };
  }, [open]);

  const activeCode = roomId ?? (codeInput.trim().toUpperCase().slice(0, 4) || '1234');
  const studentJoinUrl =
    selectedOrigin && activeCode
      ? `${selectedOrigin}/?room=${encodeURIComponent(activeCode)}&role=student`
      : '';

  // Generate scannable QR code whenever room/origin changes for host mode
  useEffect(() => {
    if (!open || !roomId || role !== 'host' || !studentJoinUrl) {
      setQrDataUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(studentJoinUrl, {
      width: 200,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [open, roomId, role, studentJoinUrl]);

  if (!open) return null;

  const cleanCode = codeInput.trim().toUpperCase().slice(0, 4);
  const isConnected = Boolean(roomId);

  const handleCopyUrl = async () => {
    if (!studentJoinUrl) return;
    try {
      await navigator.clipboard?.writeText(studentJoinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRandomize = () => {
    setCodeInput(generateRoomCode());
  };

  const handleConnect = () => {
    const targetCode = cleanCode.length === 4 ? cleanCode : '1234';
    onConnect(targetCode, selectedRole);
  };

  return (
    <div className="np-p4-modal-backdrop" data-testid="classroom-sync-modal">
      <div className="np-p4-modal" role="dialog" aria-modal="true" aria-label="교실 실시간 연동">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>📡 교실 실시간 연동</h3>
          <button type="button" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 14, color: '#bae6fd' }}>
          교실 대형 화면과 학생 태블릿을 같은 4자리 방 코드로 연결하면 학생이 색칠한 생물이 실시간으로 나타납니다.
        </p>

        <div className="np-p4-role-row" role="group" aria-label="기기 역할 선택">
          <button
            type="button"
            aria-pressed={selectedRole === 'host'}
            className={selectedRole === 'host' ? 'active' : ''}
            onClick={() => setSelectedRole('host')}
          >
            🖥️ 대형 화면(호스트)
          </button>
          <button
            type="button"
            aria-pressed={selectedRole === 'student'}
            className={selectedRole === 'student' ? 'active' : ''}
            onClick={() => setSelectedRole('student')}
          >
            🎨 학생 기기(참여)
          </button>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, fontWeight: 700 }}>
          <span>4자리 방 코드</span>
          <div className="np-p4-code-row">
            <input
              type="text"
              aria-label="4자리 방 코드"
              maxLength={4}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase().slice(0, 4))}
              placeholder="1234"
            />
            <button type="button" onClick={handleRandomize} aria-label="새 코드 생성">
              🎲 새 코드
            </button>
          </div>
        </label>

        {isConnected ? (
          <div className="np-p4-status-box" role="status" style={{ flexDirection: 'column', gap: 10 }}>
            <span>
              🟢 연결됨: <strong>{roomId}</strong> ({role === 'host' ? '대형 화면' : '학생 기기'}) · 참여 기기{' '}
              <strong>{connectedPeers}</strong>대
            </span>
            {role === 'host' && (
              <div className="np-p4-qr-box" data-testid="classroom-qr-box">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt={`방 ${roomId} 학생 접속 QR 코드`}
                    width={184}
                    height={184}
                    style={{ borderRadius: 12, background: '#fff', padding: 6 }}
                  />
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
                  <strong style={{ fontSize: 14, color: '#fef08a' }}>
                    📱 학생 폰·태블릿으로 QR 스캔
                  </strong>
                  <span style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.4 }}>
                    같은 Wi-Fi에서 QR을 스캔하면 바로 색칠·사진 촬영 화면이 열리고, 완성 작품이 이 화면으로 실시간 전송됩니다.
                  </span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <code
                      style={{
                        fontSize: 11,
                        background: 'rgba(15, 23, 42, 0.7)',
                        padding: '6px 8px',
                        borderRadius: 8,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        flex: 1,
                      }}
                    >
                      {studentJoinUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl()}
                      style={{ minWidth: 64, minHeight: 34, fontSize: 12, padding: '0 10px' }}
                    >
                      {copied ? '✓ 복사됨' : '링크복사'}
                    </button>
                  </div>
                  {lanIps.length > 1 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {lanIps.map((ip) => {
                        const port = typeof window !== 'undefined' ? window.location.port || '5188' : '5188';
                        const cand = `http://${ip}:${port}`;
                        return (
                          <button
                            key={ip}
                            type="button"
                            onClick={() => setSelectedOrigin(cand)}
                            style={{
                              minWidth: 0,
                              minHeight: 28,
                              fontSize: 11,
                              padding: '0 8px',
                              opacity: selectedOrigin === cand ? 1 : 0.65,
                            }}
                          >
                            {ip}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: '#94a3b8' }} role="status">
            ⚪ 현재 오프라인 (이 기기에만 저장 중) — <strong>연결하기</strong>를 누르면 학생 접속용 QR 코드가 생성됩니다.
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          {isConnected && (
            <button
              type="button"
              className="np-p4-modal-danger"
              onClick={onDisconnect}
              aria-label="연결 해제"
            >
              연결 해제
            </button>
          )}
          <button
            type="button"
            className="np-p4-modal-primary"
            onClick={handleConnect}
            aria-label="연결하기"
          >
            {isConnected ? '방 코드 변경' : '연결하기'}
          </button>
        </div>
      </div>
    </div>
  );
}
