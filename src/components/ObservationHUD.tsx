import { useEffect, useRef, useState } from 'react';
import type { BiomeId, CreatureRecord, SpeciesDefinition } from '../types/world';
import { useUiStore } from '../state/uiStore';
import type { WorldPort } from './worldPort';
import { CreaturePalette } from './CreaturePalette';
import { ColoringStudio, type SubmittedDrawing } from './ColoringStudio';
import { PaperScanPanel } from './PaperScanPanel';
import { BiomeSwitcher, EcosystemBar, ClassroomSyncModal } from './Phase4Controls';
import './hud.css';

export const HUD_IDLE_MS = 5000;
export const KIOSK_LONGPRESS_MS = 1000;

export type GallerySubTab = 'digital' | 'print' | 'scan';

export interface ObservationHUDProps {
  world: WorldPort;
  species: SpeciesDefinition[];
  myDrawings?: CreatureRecord[];
  getCanvas?: () => HTMLCanvasElement | null;
  onSubmitDrawing?: (drawing: SubmittedDrawing & { source?: 'digital' | 'scan' }) => Promise<void> | void;
  currentBiome?: BiomeId;
  onSelectBiome?: (id: BiomeId) => void;
  classroomRoomId?: string | null;
  classroomRole?: 'host' | 'student';
  classroomPeers?: number;
  onConnectClassroom?: (roomId: string, role: 'host' | 'student') => void;
  onDisconnectClassroom?: () => void;
}

export function ObservationHUD({
  world,
  species,
  myDrawings,
  getCanvas,
  onSubmitDrawing,
  currentBiome = 'ocean',
  onSelectBiome,
  classroomRoomId = null,
  classroomRole = 'host',
  classroomPeers = 0,
  onConnectClassroom,
  onDisconnectClassroom,
}: ObservationHUDProps) {
  const mode = useUiStore((s) => s.mode);
  const hudVisible = useUiStore((s) => s.hudVisible);
  const feedMode = useUiStore((s) => s.feedMode);
  const paletteOpen = useUiStore((s) => s.paletteOpen);
  const kioskMode = useUiStore((s) => s.kioskMode);
  const populationTotal = useUiStore((s) => s.populationTotal);
  const undoToast = useUiStore((s) => s.undoToast);
  const [clearMenu, setClearMenu] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [galleryTab, setGalleryTab] = useState<GallerySubTab>('digital');
  const [ecosystemEnabled, setEcosystemEnabled] = useState(false);
  const [trophicCounts, setTrophicCounts] = useState<{ producer: number; herbivore: number; carnivore: number } | undefined>(undefined);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [badgePop, setBadgePop] = useState(false);
  const prevPopRef = useRef(populationTotal);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (populationTotal > prevPopRef.current) {
      setBadgePop(true);
      const t = setTimeout(() => setBadgePop(false), 420);
      prevPopRef.current = populationTotal;
      return () => clearTimeout(t);
    }
    prevPopRef.current = populationTotal;
  }, [populationTotal]);

  // 5초 무조작 시 HUD 페이드
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const s = useUiStore.getState();
        if (s.mode === 'observation' && !s.paletteOpen) s.setHudVisible(false);
      }, HUD_IDLE_MS);
    };
    const onActivity = () => {
      if (!useUiStore.getState().hudVisible) useUiStore.getState().setHudVisible(true);
      arm();
    };
    const evts = ['pointermove', 'pointerdown', 'keydown'] as const;
    evts.forEach((e) => window.addEventListener(e, onActivity));
    arm();
    return () => {
      clearTimeout(timer);
      evts.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, []);

  // 월드 이벤트 구독 (개체 수 배지 + 먹이사슬 통계)
  useEffect(() => {
    if (!world.onEvent) return;
    return world.onEvent((e) => {
      if (e.type === 'POPULATION_CHANGED') {
        useUiStore.getState().setPopulation(e.totalCount, e.bySpecies);
        if (typeof e.ecosystemEnabled === 'boolean') setEcosystemEnabled(e.ecosystemEnabled);
        if (e.trophicCounts) setTrophicCounts(e.trophicCounts);
      }
    });
  }, [world]);

  // Undo 토스트 5초 만료
  useEffect(() => {
    if (!undoToast) return;
    const ms = Math.max(0, undoToast.expiresAt - Date.now());
    const t = setTimeout(() => useUiStore.getState().clearUndoToast(), ms);
    return () => clearTimeout(t);
  }, [undoToast]);

  const switchMode = (next: 'observation' | 'gallery') => {
    if (next === mode) return;
    useUiStore.getState().setMode(next);
    world.enqueue({ type: 'SET_TIME_SCALE', timeScale: next === 'gallery' ? 0 : 1 });
    setClearMenu(false);
    setMoreMenuOpen(false);
  };

  const clear = (scope: 'presets-only' | 'all-to-archive') => {
    world.enqueue({ type: 'ARCHIVE_OR_CLEAR', scope });
    useUiStore.getState().showUndoToast(
      scope === 'presets-only' ? '기본 생물을 정리했어요' : '모든 생물을 보관함으로 옮겼어요',
      5000,
    );
    setClearMenu(false);
  };

  const undoClear = () => {
    world.enqueue({ type: 'RESTORE_LAST_CLEAR' });
    useUiStore.getState().clearUndoToast();
  };

  const screenshot = () => {
    const canvas = getCanvas?.();
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `nature-park-${Date.now()}.png`;
    a.click();
  };

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.();
  };

  const startLongPress = () => {
    longPress.current = setTimeout(() => useUiStore.getState().setKioskMode(false), KIOSK_LONGPRESS_MS);
  };
  const cancelLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current);
    longPress.current = null;
  };

  if (kioskMode) {
    return (
      <div className="np-hud">
        <div
          className="np-kiosk-zone"
          data-testid="kiosk-zone"
          onPointerDown={startLongPress}
          onPointerUp={cancelLongPress}
          onPointerLeave={cancelLongPress}
          onPointerCancel={cancelLongPress}
        />
      </div>
    );
  }

  return (
    <div className="np-hud">
      <div className="np-hud-fade" data-testid="hud-root" style={{ opacity: hudVisible || moreMenuOpen ? 1 : 0.15 }}>
        <div className="np-top-left" role="group" aria-label="모드 전환">
          <button aria-pressed={mode === 'observation'} onClick={() => switchMode('observation')}>관찰</button>
          <button aria-pressed={mode === 'gallery'} onClick={() => switchMode('gallery')}>갤러리</button>
        </div>

        <div className="np-top-right">
          <span className={`np-badge${badgePop ? ' pop' : ''}`} aria-label="생물 수">🐟 {populationTotal}</span>
          {mode === 'observation' && (
            <button
              type="button"
              aria-label="메뉴"
              aria-expanded={moreMenuOpen}
              aria-pressed={moreMenuOpen}
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setClearMenu(false);
              }}
            >
              ⚙️ 메뉴
            </button>
          )}
        </div>

        {mode === 'observation' && moreMenuOpen && (
          <div className="np-more-menu" role="dialog" aria-label="관찰 설정 메뉴" data-testid="hud-more-menu">
            {onSelectBiome && (
              <div className="np-more-section">
                <span className="np-more-label">환경 (초원·사막 준비중)</span>
                <BiomeSwitcher currentBiome={currentBiome} onSelectBiome={onSelectBiome} />
              </div>
            )}
            <div className="np-more-section">
              <EcosystemBar
                enabled={ecosystemEnabled}
                trophicCounts={trophicCounts}
                onToggle={(next) => {
                  setEcosystemEnabled(next);
                  world.enqueue({ type: 'SET_ECOSYSTEM_ENABLED', enabled: next });
                }}
              />
            </div>
            <div className="np-more-actions">
              {onConnectClassroom && (
                <button
                  type="button"
                  aria-label="교실 연동"
                  aria-pressed={Boolean(classroomRoomId)}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setSyncModalOpen(true);
                  }}
                >
                  {classroomRoomId ? `📡 ${classroomRoomId}` : '📡 교실 연동'}
                </button>
              )}
              <button
                type="button"
                aria-label="스크린샷"
                onClick={() => {
                  setMoreMenuOpen(false);
                  screenshot();
                }}
              >
                📷 촬영
              </button>
              <button
                type="button"
                aria-label="전체화면"
                onClick={() => {
                  setMoreMenuOpen(false);
                  fullscreen();
                }}
              >
                ⛶ 전체화면
              </button>
            </div>
          </div>
        )}

        {mode === 'observation' && (
          <>
            <div className="np-dock">
              <button aria-pressed={feedMode} onClick={() => useUiStore.getState().toggleFeedMode()}>
                🍤 먹이 주기
              </button>
              <button aria-pressed={paletteOpen} onClick={() => useUiStore.getState().togglePalette()}>
                🐠 생물 팔레트
              </button>
              <button onClick={() => { setClearMenu((v) => !v); setMoreMenuOpen(false); }}>🧹 화면 정리</button>
            </div>
            {clearMenu && (
              <div className="np-clear-menu" role="menu">
                <button role="menuitem" onClick={() => clear('presets-only')}>기본 생물만 정리</button>
                <button role="menuitem" onClick={() => clear('all-to-archive')}>전부 보관함으로</button>
              </div>
            )}
          </>
        )}
      </div>

      {undoToast && (
        <div className="np-toast" role="status">
          <span>{undoToast.message}</span>
          <button onClick={undoClear}>되돌리기</button>
        </div>
      )}

      {mode === 'observation' && paletteOpen && (
        <CreaturePalette world={world} species={species} myDrawings={myDrawings} />
      )}

      {mode === 'gallery' && (
        <div
          data-testid="gallery-overlay"
          className="np-gallery-shell"
        >
          <div className="np-gallery-switcher" role="tablist" aria-label="갤러리 작업 선택">
            <button
              type="button"
              role="tab"
              aria-selected={galleryTab === 'digital'}
              className={galleryTab === 'digital' ? 'active' : ''}
              onClick={() => setGalleryTab('digital')}
            >
              🖌️ 디지털 색칠
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={galleryTab === 'print'}
              className={galleryTab === 'print' ? 'active' : ''}
              onClick={() => setGalleryTab('print')}
            >
              🖨️ 도안 인쇄
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={galleryTab === 'scan'}
              className={galleryTab === 'scan' ? 'active' : ''}
              onClick={() => setGalleryTab('scan')}
            >
              📸 종이 스캔
            </button>
          </div>
          <div className="np-gallery-body">
            {galleryTab === 'digital' && (
              <ColoringStudio
                biomeId={currentBiome}
                onBack={() => switchMode('observation')}
                onSubmit={async (drawing) => {
                  await onSubmitDrawing?.({ ...drawing, source: 'digital' });
                  switchMode('observation');
                }}
              />
            )}
            {galleryTab === 'print' && (
              <PaperScanPanel
                mode="print"
                biomeId={currentBiome}
                onBack={() => switchMode('observation')}
                onSubmit={async (drawing) => {
                  await onSubmitDrawing?.(drawing);
                  switchMode('observation');
                }}
              />
            )}
            {galleryTab === 'scan' && (
              <PaperScanPanel
                mode="scan"
                biomeId={currentBiome}
                onBack={() => switchMode('observation')}
                onSubmit={async (drawing) => {
                  await onSubmitDrawing?.(drawing);
                  switchMode('observation');
                }}
              />
            )}
          </div>
        </div>
      )}
      {onConnectClassroom && onDisconnectClassroom && (
        <ClassroomSyncModal
          open={syncModalOpen}
          roomId={classroomRoomId}
          role={classroomRole}
          connectedPeers={classroomPeers}
          onClose={() => setSyncModalOpen(false)}
          onConnect={(code, role) => onConnectClassroom(code, role)}
          onDisconnect={onDisconnectClassroom}
        />
      )}
    </div>
  );
}
