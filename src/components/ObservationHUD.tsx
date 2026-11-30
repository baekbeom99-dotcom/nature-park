import { useEffect, useRef, useState } from 'react';
import type { BiomeId, CreatureRecord, SpeciesDefinition } from '../types/world';
import { useUiStore } from '../state/uiStore';
import { oceanBgm } from '../audio/oceanBgm';
import type { WorldPort } from './worldPort';
import { CreaturePalette } from './CreaturePalette';
import { ColoringStudio, type SubmittedDrawing } from './ColoringStudio';
import { PaperScanPanel } from './PaperScanPanel';
import { ClassroomSyncModal } from './Phase4Controls';
import { OceanMiniGame } from './OceanMiniGame';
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
  const moreMenuOpen = useUiStore((s) => s.moreMenuOpen);
  const clearMenuOpen = useUiStore((s) => s.clearMenuOpen);
  const gameMenuOpen = useUiStore((s) => s.gameMenuOpen);
  const activeGame = useUiStore((s) => s.activeGame);
  const bgmEnabled = useUiStore((s) => s.bgmEnabled);
  const kioskMode = useUiStore((s) => s.kioskMode);
  const populationTotal = useUiStore((s) => s.populationTotal);
  const undoToast = useUiStore((s) => s.undoToast);
  const [galleryTab, setGalleryTab] = useState<GallerySubTab>('digital');
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [badgePop, setBadgePop] = useState(false);
  const prevPopRef = useRef(populationTotal);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 배경음악 자동 시작 (브라우저 오토플레이 정책 대응: 첫 터치/클릭 시 페이드인)
  useEffect(() => {
    oceanBgm.setEnabled(bgmEnabled);
  }, [bgmEnabled]);

  useEffect(() => {
    const onFirstGesture = () => {
      if (useUiStore.getState().bgmEnabled) {
        oceanBgm.unlockAndStart();
      }
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  // 빈 곳을 누르면 열려있는 메뉴(설정 메뉴, 화면 정리, 생물 추가 팔레트, 게임 메뉴) 자동 닫기
  useEffect(() => {
    if (!moreMenuOpen && !clearMenuOpen && !paletteOpen && !gameMenuOpen) return;
    const onOutsidePointerDown = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target) {
        useUiStore.getState().closeAllMenus();
        return;
      }
      const ui = useUiStore.getState();
      if (
        ui.moreMenuOpen &&
        !target.closest('.np-more-menu') &&
        !target.closest('[data-menu-trigger="more"]')
      ) {
        ui.setMoreMenuOpen(false);
      }
      if (
        ui.clearMenuOpen &&
        !target.closest('.np-clear-menu') &&
        !target.closest('[data-menu-trigger="clear"]')
      ) {
        ui.setClearMenuOpen(false);
      }
      if (
        ui.paletteOpen &&
        !target.closest('.np-palette') &&
        !target.closest('[data-menu-trigger="palette"]')
      ) {
        ui.setPaletteOpen(false);
      }
      if (
        ui.gameMenuOpen &&
        !target.closest('.np-game-menu') &&
        !target.closest('[data-menu-trigger="game"]')
      ) {
        ui.setGameMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown);
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointerDown);
    };
  }, [moreMenuOpen, clearMenuOpen, paletteOpen, gameMenuOpen]);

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
        if (s.mode === 'observation' && !s.paletteOpen && !s.moreMenuOpen && !s.clearMenuOpen) {
          s.setHudVisible(false);
        }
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
    useUiStore.getState().closeAllMenus();
  };

  const clear = (scope: 'presets-only' | 'all-to-archive') => {
    world.enqueue({ type: 'ARCHIVE_OR_CLEAR', scope });
    useUiStore.getState().showUndoToast(
      scope === 'presets-only' ? '기본 생물을 정리했어요' : '모든 생물을 보관함으로 옮겼어요',
      5000,
    );
    useUiStore.getState().setClearMenuOpen(false);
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

  if (activeGame && mode === 'observation') {
    return (
      <OceanMiniGame
        gameType={activeGame}
        onExit={() => useUiStore.getState().setActiveGame(null)}
      />
    );
  }

  return (
    <div className="np-hud">
      <div
        className="np-hud-fade"
        data-testid="hud-root"
        style={{
          opacity: hudVisible || moreMenuOpen || clearMenuOpen || paletteOpen || gameMenuOpen ? 1 : 0.15,
        }}
      >
        <div className="np-top-left" role="group" aria-label="모드 전환">
          <button aria-pressed={mode === 'observation'} onClick={() => switchMode('observation')}>관찰</button>
          <button aria-pressed={mode === 'gallery'} onClick={() => switchMode('gallery')}>갤러리</button>
        </div>

        <div className="np-top-right">
          <span className={`np-badge${badgePop ? ' pop' : ''}`} aria-label="생물 수">🐟 {populationTotal}</span>
          <button
            type="button"
            aria-label={bgmEnabled ? '배경음악 끄기' : '배경음악 켜기'}
            aria-pressed={bgmEnabled}
            onClick={() => useUiStore.getState().toggleBgm()}
            title={bgmEnabled ? '배경음악 끄기' : '배경음악 켜기'}
          >
            {bgmEnabled ? '🔊 음악' : '🔇 음악 끔'}
          </button>
          {mode === 'observation' && (
            <button
              type="button"
              data-menu-trigger="more"
              aria-label="메뉴"
              aria-expanded={moreMenuOpen}
              aria-pressed={moreMenuOpen}
              onClick={() => {
                useUiStore.getState().setMoreMenuOpen(!moreMenuOpen);
              }}
            >
              ⚙️ 메뉴
            </button>
          )}
        </div>

        {mode === 'observation' && moreMenuOpen && (
          <div className="np-more-menu" role="dialog" aria-label="관찰 설정 메뉴" data-testid="hud-more-menu">
            <div className="np-more-actions">
              {onConnectClassroom && (
                <button
                  type="button"
                  aria-label="교실 연동"
                  aria-pressed={Boolean(classroomRoomId)}
                  onClick={() => {
                    useUiStore.getState().setMoreMenuOpen(false);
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
                  useUiStore.getState().setMoreMenuOpen(false);
                  screenshot();
                }}
              >
                📷 촬영
              </button>
              <button
                type="button"
                aria-label="전체화면"
                onClick={() => {
                  useUiStore.getState().setMoreMenuOpen(false);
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
              <button
                data-menu-trigger="palette"
                aria-pressed={paletteOpen}
                onClick={() => useUiStore.getState().togglePalette()}
              >
                🐠 생물 추가
              </button>
              <button
                data-menu-trigger="clear"
                aria-expanded={clearMenuOpen}
                aria-pressed={clearMenuOpen}
                onClick={() => useUiStore.getState().setClearMenuOpen(!clearMenuOpen)}
              >
                🧹 화면 정리
              </button>
              <button
                data-menu-trigger="game"
                aria-expanded={gameMenuOpen}
                aria-pressed={gameMenuOpen}
                onClick={() => useUiStore.getState().setGameMenuOpen(!gameMenuOpen)}
              >
                🎮 게임
              </button>
            </div>
            {clearMenuOpen && (
              <div className="np-clear-menu" role="menu">
                <button role="menuitem" onClick={() => clear('presets-only')}>기본 생물만 정리</button>
                <button role="menuitem" onClick={() => clear('all-to-archive')}>전부 보관함으로</button>
              </div>
            )}
            {gameMenuOpen && (
              <div className="np-clear-menu np-game-menu" role="menu" aria-label="미니게임 선택">
                <button
                  role="menuitem"
                  onClick={() => useUiStore.getState().setActiveGame('shark-defense')}
                >
                  🦈 상어 쫓아내기 대작전
                </button>
                <button
                  role="menuitem"
                  onClick={() => useUiStore.getState().setActiveGame('bubble-pop')}
                >
                  🫧 황금 진주 방울 터뜨리기
                </button>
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
