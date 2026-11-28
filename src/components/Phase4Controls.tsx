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

  // Generate scannable QR code IMMEDIATELY whenever modal is open in host tab (even before clicking connect!)
  useEffect(() => {
    if (!open || selectedRole !== 'host' || !studentJoinUrl) {
      setQrDataUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(studentJoinUrl, {
      width: 220,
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
  }, [open, selectedRole, studentJoinUrl]);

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
      <div className="np-p4-modal np-p4-modal-wide" role="dialog" aria-modal="true" aria-label="교실 실시간 연동">
        <div className="np-p4-modal-head">
          <h3>📡 교실 실시간 연동</h3>
          <button type="button" className="np-p4-close-btn" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>

        {/* 1단계: 기기 역할 선택 */}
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

        {/* 연결 상태 배너 */}
        {isConnected ? (
          <div className="np-p4-status-box" role="status">
            <span>
              🟢 연결됨: <strong>{roomId}</strong> ({role === 'host' ? '대형 화면' : '학생 기기'}) · 참여 기기{' '}
              <strong>{connectedPeers}</strong>대
            </span>
          </div>
        ) : (
          <div className="np-p4-offline-bar" role="status">
            ⚪ 아직 연결 전입니다. 아래 <strong>[연결하기]</strong>를 누르면 실시간 연동이 시작됩니다.
          </div>
        )}

        {/* 2단계: 방 코드 설정 */}
        <div className="np-p4-code-card">
          <span className="np-p4-step-title">
            {selectedRole === 'host' ? '① 방 코드 확인 (4자리)' : '① 선생님 화면의 4자리 방 코드 입력'}
          </span>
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
        </div>

        {/* 3단계: 역할별 쉬운 안내 + 대형 화면일 때 QR 코드 즉시 표시! */}
        {selectedRole === 'host' ? (
          <div className="np-p4-qr-panel" data-testid="classroom-qr-box">
            <div className="np-p4-qr-img-wrap">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`방 ${activeCode} 학생 접속 QR 코드`}
                  width={176}
                  height={176}
                />
              ) : (
                <div className="np-p4-qr-placeholder">QR 생성 중...</div>
              )}
              <span className="np-p4-qr-caption">
                {isConnected ? '🟢 학생 스캔 대기중' : '방 코드: ' + activeCode}
              </span>
            </div>

            <div className="np-p4-guide-col">
              <span className="np-p4-step-title">② 학생 연동 방법 (3단계)</span>
              <ol className="np-p4-steps">
                <li>
                  아래 <strong>[연결하기]</strong>를 눌러 교실 방을 열어주세요.
                </li>
                <li>
                  학생 폰·태블릿 카메라로 왼쪽 <strong>QR 코드</strong>를 스캔하세요.
                </li>
                <li>
                  학생이 색칠해 보내면 <strong>이 바다 화면에 바로 나타납니다!</strong>
                </li>
              </ol>

              <div className="np-p4-link-row">
                <code className="np-p4-link-code">{studentJoinUrl}</code>
                <button
                  type="button"
                  className="np-p4-copy-btn"
                  onClick={() => void handleCopyUrl()}
                >
                  {copied ? '✓ 복사됨' : '링크 복사'}
                </button>
              </div>

              {lanIps.length > 1 && (
                <div className="np-p4-ip-row">
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>네트워크 선택:</span>
                  {lanIps.map((ip) => {
                    const port = typeof window !== 'undefined' ? window.location.port || '5188' : '5188';
                    const cand = `http://${ip}:${port}`;
                    return (
                      <button
                        key={ip}
                        type="button"
                        className="np-p4-ip-btn"
                        onClick={() => setSelectedOrigin(cand)}
                        style={{ opacity: selectedOrigin === cand ? 1 : 0.6 }}
                      >
                        {ip}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="np-p4-student-guide">
            <span className="np-p4-step-title">② 학생 기기 참여 방법</span>
            <ol className="np-p4-steps">
              <li>
                위 입력칸에 선생님 대형 화면의 <strong>4자리 방 코드</strong>를 입력하세요.
              </li>
              <li>
                아래 <strong>[연결하기]</strong>를 누른 뒤, 상단 <strong>[갤러리]</strong>에서 색칠하고 <strong>[바다로 보내기]</strong>를 누르면 선생님 화면에 바로 전송됩니다!
              </li>
            </ol>
          </div>
        )}

        <div className="np-p4-modal-footer">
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
