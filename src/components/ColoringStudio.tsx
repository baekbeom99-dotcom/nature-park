import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  COLORING_TEMPLATES,
  FREE_DRAW_TEMPLATE,
  FREE_DRAW_TEMPLATE_ID,
  createFreeDrawLayers,
  getCachedTemplateLayers,
  hasAssetTemplate,
  loadTemplateLayersAsync,
  renderTemplateLayers,
  type ColoringTemplateMeta,
} from '../gallery/templates';
import { ColoringEngine } from '../gallery/coloringEngine';
import type { BiomeId } from '../types/world';
import './studio.css';

export interface SubmittedDrawing {
  speciesId: string;
  templateId: string;
  nickname: string;
  studentName: string;
  speechBubble?: string;
  textureCanvas: HTMLCanvasElement;
  textureBlob: Blob;
  thumbBlob: Blob;
}

export interface ColoringStudioProps {
  biomeId?: BiomeId;
  onBack: () => void;
  onSubmit: (drawing: SubmittedDrawing) => Promise<void> | void;
}

const BIOME_BUTTON_LABELS: Record<BiomeId, { back: string; send: string }> = {
  ocean: { back: '바다로 돌아가기', send: '🌊 바다로 보내기' },
  grassland: { back: '초원으로 돌아가기', send: '🌿 초원으로 보내기' },
  desert: { back: '사막으로 돌아가기', send: '🏜️ 사막으로 보내기' },
};

export type StudioTool = 'brush' | 'fill' | 'eraser';
export type BrushSizeKey = 'sm' | 'md' | 'lg';

export const BRUSH_SIZES: { key: BrushSizeKey; label: string; radius: number }[] = [
  { key: 'sm', label: '소', radius: 8 },
  { key: 'md', label: '중', radius: 18 },
  { key: 'lg', label: '대', radius: 34 },
];

export const STUDIO_PALETTE: { hex: string; nameKo: string }[] = [
  { hex: '#FF595E', nameKo: '산호 빨강' },
  { hex: '#FF7F50', nameKo: '코랄 주황' },
  { hex: '#FF924C', nameKo: '귤색' },
  { hex: '#FFCA3A', nameKo: '해바라기 노랑' },
  { hex: '#FFF07C', nameKo: '레몬 크림' },
  { hex: '#C5CA30', nameKo: '연두' },
  { hex: '#8AC926', nameKo: '초록잎' },
  { hex: '#38B000', nameKo: '바다초록' },
  { hex: '#52B788', nameKo: '민트 초록' },
  { hex: '#72EFDD', nameKo: '에메랄드 민트' },
  { hex: '#4CC9F0', nameKo: '하늘 파랑' },
  { hex: '#1982C4', nameKo: '바다 파랑' },
  { hex: '#3A86FF', nameKo: '코발트 파랑' },
  { hex: '#4361EE', nameKo: '깊은 바다' },
  { hex: '#6A4C93', nameKo: '보라 조개' },
  { hex: '#B5179E', nameKo: '자주 산호' },
  { hex: '#FF70A6', nameKo: '분홍 말미잘' },
  { hex: '#FFADAD', nameKo: '파스텔 분홍' },
  { hex: '#FFD6A5', nameKo: '살구 크림' },
  { hex: '#FDFFB6', nameKo: '파스텔 노랑' },
  { hex: '#CAFFBF', nameKo: '파스텔 민트' },
  { hex: '#A0C4FF', nameKo: '파스텔 블루' },
  { hex: '#BDB2FF', nameKo: '파스텔 라벤더' },
  { hex: '#FFFFFF', nameKo: '하양' },
  { hex: '#1E293B', nameKo: '검정' },
];

const FREE_DRAW_MOTION_STYLES: { speciesId: string; label: string }[] = [
  { speciesId: 'blue-tang', label: '🐟 헤엄치기' },
  { speciesId: 'jellyfish', label: '🪼 둥둥 뜨기' },
  { speciesId: 'crab', label: '🦀 바닥 걷기' },
  { speciesId: 'baby-dolphin', label: '🐬 점프 돌고래' },
];

const CANVAS_SIZE = 512;

export function ColoringStudio({ biomeId, onBack, onSubmit }: ColoringStudioProps) {
  const availableTemplates = useMemo(() => {
    const base = !biomeId
      ? COLORING_TEMPLATES
      : (() => {
          const filtered = COLORING_TEMPLATES.filter((t) => t.biomeId === biomeId);
          return filtered.length > 0 ? filtered : COLORING_TEMPLATES;
        })();
    return [FREE_DRAW_TEMPLATE, ...base];
  }, [biomeId]);

  const initialTpl = availableTemplates.find((t) => !t.freeDraw) ?? availableTemplates[0];
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(initialTpl.id);
  const [freeDrawSpeciesId, setFreeDrawSpeciesId] = useState<string>('blue-tang');
  const [hasFreeDrawing, setHasFreeDrawing] = useState<boolean>(false);
  const [tool, setTool] = useState<StudioTool>('brush');
  const [brushSize, setBrushSize] = useState<BrushSizeKey>('md');
  const [color, setColor] = useState<string>(initialTpl.accentColor || STUDIO_PALETTE[0].hex);
  const [studentName, setStudentName] = useState<string>('');
  const [nickname, setNickname] = useState<string>(initialTpl.defaultNickname || initialTpl.nameKo);
  const [speechBubble, setSpeechBubble] = useState<string>('');
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const [canRedo, setCanRedo] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [activePopover, setActivePopover] = useState<'none' | 'color' | 'info'>('none');

  // 환경(바이옴) 변경 시 해당 환경의 첫 번째 도안으로 자동 전환
  useEffect(() => {
    if (!availableTemplates.some((t) => t.id === selectedTemplateId)) {
      const next = availableTemplates.find((t) => !t.freeDraw) ?? availableTemplates[0];
      setSelectedTemplateId(next.id);
      setNickname(next.defaultNickname || next.nameKo);
      if (next.accentColor) setColor(next.accentColor);
    }
  }, [availableTemplates, selectedTemplateId]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ColoringEngine | null>(null);
  const drawingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const currentTemplate: ColoringTemplateMeta =
    availableTemplates.find((t) => t.id === selectedTemplateId) ?? availableTemplates[0];
  const isFreeDraw = Boolean(currentTemplate.freeDraw);
  const biomeLabels = BIOME_BUTTON_LABELS[biomeId ?? 'ocean'];

  const syncRender = useCallback(() => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine) return;
    if (canvas) {
      engine.renderToCanvas(canvas);
    }
    setCanUndo(engine.canUndo());
    setCanRedo(engine.canRedo());
    setHasFreeDrawing(engine.hasPaintedPixels());
  }, []);

  // 도안 전환 시 엔진 초기화 (자유 그리기 + 고화질 도안 직접 로드)
  useEffect(() => {
    let cancelled = false;

    if (selectedTemplateId === FREE_DRAW_TEMPLATE_ID) {
      const freeLayers = createFreeDrawLayers(CANVAS_SIZE);
      engineRef.current = new ColoringEngine(freeLayers);
      syncRender();
      return () => {
        cancelled = true;
      };
    }

    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const cached = getCachedTemplateLayers(selectedTemplateId, CANVAS_SIZE);

    if (cached) {
      engineRef.current = new ColoringEngine(cached);
      syncRender();
      return () => {
        cancelled = true;
      };
    }

    if (!hasAssetTemplate(selectedTemplateId) || isJsdom) {
      const layers = renderTemplateLayers(selectedTemplateId, CANVAS_SIZE);
      engineRef.current = new ColoringEngine(layers);
      syncRender();
      return () => {
        cancelled = true;
      };
    }

    // Clear canvas cleanly while fetching the high-res PNG outline so no vector fallback flashes
    engineRef.current = null;
    setCanUndo(false);
    setCanRedo(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }

    void loadTemplateLayersAsync(selectedTemplateId, CANVAS_SIZE).then((hdLayers) => {
      if (cancelled) return;
      engineRef.current = new ColoringEngine(hdLayers);
      syncRender();
    });

    return () => {
      cancelled = true;
    };
  }, [selectedTemplateId, syncRender]);

  // 빈 곳 클릭 시 열려있는 색상/이름 팝오버 닫기
  useEffect(() => {
    if (activePopover === 'none') return;
    const onOutsidePointerDown = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (
        !target ||
        (!target.closest('.np-studio-popover') && !target.closest('[data-popover-trigger]'))
      ) {
        setActivePopover('none');
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown);
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointerDown);
    };
  }, [activePopover]);

  const handleSelectTemplate = (tpl: ColoringTemplateMeta) => {
    setSelectedTemplateId(tpl.id);
    setNickname(tpl.defaultNickname || tpl.nameKo);
    if (tpl.accentColor) {
      setColor(tpl.accentColor);
    }
  };

  const toCanvasCoords = (ev: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || CANVAS_SIZE;
    const h = rect.height || CANVAS_SIZE;
    const rawX = ((ev.clientX - rect.left) / w) * canvas.width;
    const rawY = ((ev.clientY - rect.top) / h) * canvas.height;
    const x = Number.isFinite(rawX) ? Math.round(rawX) : Math.floor(canvas.width / 2);
    const y = Number.isFinite(rawY) ? Math.round(rawY) : Math.floor(canvas.height / 2);
    return {
      x: Math.max(0, Math.min(canvas.width - 1, x)),
      y: Math.max(0, Math.min(canvas.height - 1, y)),
    };
  };

  const currentRadius =
    BRUSH_SIZES.find((b) => b.key === brushSize)?.radius ?? BRUSH_SIZES[1].radius;

  const handlePointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    if (!engine) return;
    const pt = toCanvasCoords(ev);

    if (tool === 'fill') {
      engine.floodFill(pt.x, pt.y, color);
      syncRender();
      return;
    }

    try {
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
    } catch {
      // jsdom does not implement setPointerCapture
    }
    engine.commitStep();
    drawingRef.current = { active: true, lastX: pt.x, lastY: pt.y };
    engine.drawStroke(pt.x, pt.y, pt.x, pt.y, currentRadius, color, tool === 'eraser');
    syncRender();
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    if (!engine || !drawingRef.current.active) return;
    const pt = toCanvasCoords(ev);
    engine.drawStroke(
      drawingRef.current.lastX,
      drawingRef.current.lastY,
      pt.x,
      pt.y,
      currentRadius,
      color,
      tool === 'eraser',
    );
    drawingRef.current.lastX = pt.x;
    drawingRef.current.lastY = pt.y;
    syncRender();
  };

  const finishStroke = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    syncRender();
  };

  const handleUndo = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.undo()) syncRender();
  };

  const handleRedo = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.redo()) syncRender();
  };

  const handleClear = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.clear();
    syncRender();
  };

  const handleSubmit = async () => {
    const engine = engineRef.current;
    if (!engine || submitting) return;
    if (isFreeDraw && !engine.hasPaintedPixels()) return;
    setSubmitting(true);
    try {
      const textureCanvas = engine.exportTextureCanvas();
      const { textureBlob, thumbBlob } = await engine.exportBlobs();
      const cleanStudent = studentName.trim().slice(0, 12);
      const cleanNickname =
        nickname.trim().slice(0, 16) || currentTemplate.defaultNickname || currentTemplate.nameKo;
      const cleanSpeech = speechBubble.trim().slice(0, 20);
      await onSubmit({
        speciesId: isFreeDraw ? freeDrawSpeciesId : currentTemplate.speciesId,
        templateId: currentTemplate.id,
        nickname: cleanNickname,
        studentName: cleanStudent,
        speechBubble: cleanSpeech || undefined,
        textureCanvas,
        textureBlob,
        thumbBlob,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="np-studio" aria-label="디지털 컬러링 스튜디오" data-testid="coloring-studio">
      <header className="np-studio-header">
        <button type="button" onClick={onBack} aria-label={biomeLabels.back}>
          ← 돌아가기
        </button>

        <div className="np-studio-templates" role="tablist" aria-label="도안 선택">
          {availableTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              role="tab"
              aria-selected={tpl.id === selectedTemplateId}
              className={tpl.id === selectedTemplateId ? 'active' : ''}
              onClick={() => handleSelectTemplate(tpl)}
            >
              {tpl.emoji} {tpl.nameKo}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="np-studio-submit"
          onClick={() => void handleSubmit()}
          disabled={submitting || (isFreeDraw && !hasFreeDrawing)}
          aria-label={biomeLabels.send.replace(/^[^\s]+\s/, '')}
        >
          {biomeLabels.send}
        </button>
      </header>

      <div className="np-studio-workspace">
        {isFreeDraw && (
          <div className="np-studio-motion-bar" role="group" aria-label="자유 그리기 움직임 선택">
            <span className="np-studio-motion-label">움직임:</span>
            {FREE_DRAW_MOTION_STYLES.map((m) => (
              <button
                key={m.speciesId}
                type="button"
                aria-pressed={freeDrawSpeciesId === m.speciesId}
                onClick={() => setFreeDrawSpeciesId(m.speciesId)}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}

        <div
          className="np-studio-stage"
          onPointerDown={() => {
            if (activePopover !== 'none') setActivePopover('none');
          }}
        >
          <div className={`np-studio-canvas-frame${isFreeDraw ? ' np-studio-canvas-frame--free' : ''}`}>
            <canvas
              ref={canvasRef}
              width={CANVAS_SIZE}
              height={CANVAS_SIZE}
              className="np-studio-canvas"
              data-testid="studio-canvas"
              aria-label={`${currentTemplate.nameKo} 색칠 도화지`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              onPointerLeave={finishStroke}
            />
            {isFreeDraw && !hasFreeDrawing && (
              <div className="np-studio-free-hint" aria-hidden="true">
                ✏️ 도안 없이 자유롭게 그려보세요!
                <span>배경은 자동으로 투명하게 제거되어 바다로 보내져요</span>
              </div>
            )}
          </div>
        </div>

        {activePopover === 'color' && (
          <div className="np-studio-popover np-studio-popover-color" role="dialog" aria-label="색상 팔레트 팝업">
            <div className="np-studio-popover-head">
              <span className="np-studio-section-label">색상 팔레트 ({STUDIO_PALETTE.length}색)</span>
              <button
                type="button"
                className="np-studio-popover-close"
                aria-label="색상 팝업 닫기"
                onClick={() => setActivePopover('none')}
              >
                ✕
              </button>
            </div>
            <div className="np-studio-swatches" role="group" aria-label="색상 팔레트">
              {STUDIO_PALETTE.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  className="np-studio-swatch"
                  style={{ backgroundColor: sw.hex }}
                  aria-label={sw.nameKo}
                  aria-pressed={color.toUpperCase() === sw.hex.toUpperCase()}
                  onClick={() => {
                    setColor(sw.hex);
                    if (tool === 'eraser') setTool('brush');
                    setActivePopover('none');
                  }}
                />
              ))}
            </div>
            <label className="np-studio-custom-color">
              <span>직접 고르기</span>
              <input
                type="color"
                aria-label="커스텀 색상"
                value={color}
                onChange={(e) => {
                  setColor(e.target.value);
                  if (tool === 'eraser') setTool('brush');
                }}
              />
            </label>
          </div>
        )}

        {activePopover === 'info' && (
          <div className="np-studio-popover np-studio-popover-info" role="dialog" aria-label="이름 및 말풍선 설정">
            <div className="np-studio-popover-head">
              <span className="np-studio-section-label">🏷️ 이름 · 💬 말풍선</span>
              <button
                type="button"
                className="np-studio-popover-close"
                aria-label="정보 팝업 닫기"
                onClick={() => setActivePopover('none')}
              >
                ✕
              </button>
            </div>
            <label className="np-studio-field">
              <span>내 이름</span>
              <input
                type="text"
                aria-label="내 이름"
                placeholder="예: 민준"
                maxLength={12}
                value={studentName}
                onChange={(e) => setStudentName(e.target.value.slice(0, 12))}
              />
            </label>

            <label className="np-studio-field">
              <span>생물 이름</span>
              <input
                type="text"
                aria-label="생물 이름"
                placeholder={currentTemplate.defaultNickname || currentTemplate.nameKo}
                maxLength={16}
                value={nickname}
                onChange={(e) => setNickname(e.target.value.slice(0, 16))}
              />
            </label>

            <label className="np-studio-field">
              <span>💬 말풍선 (선택)</span>
              <input
                type="text"
                aria-label="말풍선"
                placeholder="예: 안녕! 같이 놀자!"
                maxLength={20}
                value={speechBubble}
                onChange={(e) => setSpeechBubble(e.target.value.slice(0, 20))}
              />
            </label>

            <button
              type="button"
              className="np-studio-submit"
              style={{ width: '100%' }}
              onClick={() => setActivePopover('none')}
            >
              ✓ 완료
            </button>
          </div>
        )}

        <footer className="np-studio-dock" aria-label="채색 도구 모음">
          <div className="np-studio-dock-group" role="group" aria-label="채색 도구">
            <button
              type="button"
              aria-pressed={tool === 'brush'}
              onClick={() => setTool('brush')}
            >
              🖌️ 브러시
            </button>
            <button
              type="button"
              aria-pressed={tool === 'fill'}
              onClick={() => setTool('fill')}
            >
              🪣 채우기
            </button>
            <button
              type="button"
              aria-pressed={tool === 'eraser'}
              onClick={() => setTool('eraser')}
            >
              🧽 지우개
            </button>
          </div>

          <div className="np-studio-dock-divider" aria-hidden="true" />

          <div className="np-studio-dock-group" role="group" aria-label="브러시 크기">
            {BRUSH_SIZES.map((b) => (
              <button
                key={b.key}
                type="button"
                className="np-studio-size-btn"
                aria-pressed={brushSize === b.key}
                onClick={() => setBrushSize(b.key)}
              >
                {b.label}
              </button>
            ))}
          </div>

          <div className="np-studio-dock-divider" aria-hidden="true" />

          <div className="np-studio-dock-group" role="group" aria-label="색상 및 정보">
            <button
              type="button"
              data-popover-trigger="color"
              aria-expanded={activePopover === 'color'}
              aria-pressed={activePopover === 'color'}
              aria-label="색상 팔레트 열기"
              onClick={() => setActivePopover((p) => (p === 'color' ? 'none' : 'color'))}
            >
              <span className="np-studio-color-dot" style={{ backgroundColor: color }} />
              색상
            </button>
            <button
              type="button"
              data-popover-trigger="info"
              aria-expanded={activePopover === 'info'}
              aria-pressed={activePopover === 'info'}
              aria-label="이름 및 말풍선 입력"
              onClick={() => setActivePopover((p) => (p === 'info' ? 'none' : 'info'))}
            >
              💬 이름·말풍선{speechBubble.trim() ? ' ●' : ''}
            </button>
          </div>

          <div className="np-studio-dock-divider" aria-hidden="true" />

          <div className="np-studio-dock-group" role="group" aria-label="편집">
            <button
              type="button"
              className="np-studio-icon-btn"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label="되돌리기"
              title="되돌리기"
            >
              ↩️
            </button>
            <button
              type="button"
              className="np-studio-icon-btn"
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label="다시하기"
              title="다시하기"
            >
              ↪️
            </button>
            <button
              type="button"
              className="np-studio-icon-btn"
              onClick={handleClear}
              aria-label="비우기"
              title="비우기"
            >
              🗑️
            </button>
          </div>
        </footer>
      </div>
    </section>
  );
}
